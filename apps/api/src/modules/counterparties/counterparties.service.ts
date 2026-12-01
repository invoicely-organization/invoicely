import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  COUNTERPARTIES_PAGE_SIZE,
  COUNTERPARTY_MESSAGES,
  type Counterparty,
  type CounterpartyChanges,
  type NewCounterparty,
  type ViesCheck,
  counterpartyAfterChanges,
  counterpartyIdTypeOf,
  counterpartySearchTerms,
  counterpartyTypeOf,
  createCounterpartySchema,
  uuidSchema,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { storedAnswer, withIdempotency } from '../../common/idempotency/index.js';
import { ViesClient } from '../../common/registry/index.js';
import { validationFailedOf } from '../../common/validation/index.js';
import { workspacesQueries } from '../workspaces/index.js';
import { lastViesCheckOf } from './counterparties.queries.js';
import * as repository from './counterparties.repository.js';

function view(row: repository.CounterpartyRow): Counterparty {
  const check = lastViesCheckOf(row);
  return {
    id: row.id,
    type: counterpartyTypeOf(row),
    idType: row.idType,
    name: row.name,
    nameLatin: row.nameLatin,
    eik: row.eik,
    vatNumber: row.vatNumber,
    registrationNumber: row.registrationNumber,
    country: row.country,
    street: row.street,
    streetNumber: row.streetNumber,
    city: row.city,
    postalCode: row.postalCode,
    region: row.region,
    ibans: row.ibans,
    relatedPartyFrom: row.relatedPartyFrom,
    relatedPartyTo: row.relatedPartyTo,
    lastViesCheck: check === null ? null : { valid: check.valid, checkedAt: check.checkedAt, returnedName: check.returnedName },
    version: row.version,
  };
}

// The counterparty as stored: the type of the contract becomes `is_person` and the country, `id_type` is derived on the
// server (ADR-003 §5; INV-143 К2).
function fieldsOf(c: NewCounterparty): repository.CounterpartyFields {
  return {
    name: c.name,
    nameLatin: c.nameLatin,
    eik: c.eik,
    vatNumber: c.vatNumber,
    idType: counterpartyIdTypeOf(c),
    registrationNumber: c.registrationNumber,
    country: c.country,
    street: c.street,
    streetNumber: c.streetNumber,
    city: c.city,
    postalCode: c.postalCode,
    region: c.region,
    isPerson: c.type === 'person',
    relatedPartyFrom: c.relatedPartyFrom,
    relatedPartyTo: c.relatedPartyTo,
  };
}

// New rows of the IBANs of a counterparty (ids made by the application, ADR-003 §1).
function ibanRows(ibans: readonly string[], at: Date): { id: string; iban: string }[] {
  return ibans.map((iban) => ({ id: uuidV7(at.getTime()), iban }));
}

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: COUNTERPARTY_MESSAGES.notFound });
}

// INV-143 К4: the company has a counterparty with the ЕИК or the VAT number: 409 with its id, for the link to it.
function alreadyExists(existingId: string): AppError {
  return new AppError({ code: 'COUNTERPARTY_EXISTS', status: 409, message: COUNTERPARTY_MESSAGES.exists, details: { existingId } });
}

// The cursor of the next page (ADR-002 §8 "Списъци"): the id of the last counterparty of the page; the next page
// starts after it in the order of the list. A cursor that is not an id is 400 VALIDATION_FAILED on the field `cursor`.
const cursorSchema = z.object({ cursor: uuidSchema });

function afterIdOf(cursor: string | undefined): string | null {
  if (cursor === undefined) return null;
  const parsed = cursorSchema.safeParse({ cursor });
  if (!parsed.success) throw validationFailedOf(cursorSchema, parsed.error, { cursor });
  return parsed.data.cursor;
}

// The counterparties of a company (INV-143; ADR-003 §5; ADR-002 §9 "Контрагенти"): the only writer of counterparties,
// counterparty_ibans and vies_checks (ADR-011). Each scenario is one transaction of the company (ADR-002 §5); every
// write first waits for the one before it on the same company, so one ЕИК or VAT number stays once (К4). The rules of the
// fields are those of the contract (INV-132), the same the mocks of the web use.
@Injectable()
export class CounterpartiesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly vies: ViesClient,
  ) {}

  // GET /companies/{companyId}/counterparties: by name, 100 a page (К6); `q` by `counterpartySearchTerms`.
  async list(
    user: AuthUser,
    companyId: string,
    query: { q?: string | undefined; cursor?: string | undefined },
  ): Promise<{ items: Counterparty[]; nextCursor: string | null }> {
    const afterId = afterIdOf(query.cursor);
    const terms = counterpartySearchTerms(query.q ?? '');
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const rows = await repository.listCounterparties(tx, { terms, afterId, limit: COUNTERPARTIES_PAGE_SIZE + 1 });
      const items = rows.slice(0, COUNTERPARTIES_PAGE_SIZE).map(view);
      const last = items.at(-1);
      return { items, nextCursor: rows.length > COUNTERPARTIES_PAGE_SIZE && last !== undefined ? last.id : null };
    });
  }

  async get(user: AuthUser, companyId: string, id: string): Promise<Counterparty> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findCounterparty(tx, id);
      if (row === null) throw notFound();
      return view(row);
    });
  }

  // POST /companies/{companyId}/counterparties with Idempotency-Key (ADR-002 §8; К3): the counterparty and its IBANs
  // (К1); a ЕИК or VAT number the company has is 409 (К4).
  async create(user: AuthUser, companyId: string, input: NewCounterparty, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/counterparties`, body: input, companyId, at }, 201, async () => {
        await repository.lockCounterparties(tx);
        const existingId = await repository.findIdByIdentifier(tx, input, null);
        if (existingId !== null) throw alreadyExists(existingId);
        const id = uuidV7(at.getTime());
        await repository.insertCounterparty(tx, { id, at, fields: fieldsOf(input) });
        await repository.setIbans(tx, id, ibanRows(input.ibans, at), at);
        const row = await repository.findCounterparty(tx, id);
        if (row === null) throw notFound();
        return view(row);
      }),
    );
  }

  // PATCH /companies/{companyId}/counterparties/{counterpartyId} with the version the user saw (ADR-002 §8): another
  // version is 409 VERSION_CONFLICT with the counterparty as it is now, who changed it and when (К7). The rules between
  // the fields are checked on the counterparty after the change (INV-132 `counterpartyAfterChanges`); `ibans` is the
  // whole new list (К8).
  async update(user: AuthUser, companyId: string, id: string, changes: CounterpartyChanges): Promise<Counterparty> {
    const at = this.clock.now();
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      await repository.lockCounterparties(tx);
      const before = await repository.findCounterparty(tx, id);
      if (before === null) throw notFound();
      if (before.version !== changes.version) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: COUNTERPARTY_MESSAGES.versionConflict,
          details: {
            current: view(before),
            changedBy: { id: before.updatedById, name: (await workspacesQueries.userName(tx, before.updatedById)) ?? before.updatedById },
            changedAt: before.updatedAt.toISOString(),
          },
        });
      }
      const after = counterpartyAfterChanges(view(before), changes);
      const parsed = createCounterpartySchema.safeParse(after);
      if (!parsed.success) throw validationFailedOf(createCounterpartySchema, parsed.error, after);
      const existingId = await repository.findIdByIdentifier(tx, parsed.data, id);
      if (existingId !== null) throw alreadyExists(existingId);
      if (!(await repository.updateCounterparty(tx, { id, version: changes.version, at, fields: fieldsOf(parsed.data) }))) {
        throw notFound();
      }
      if (changes.ibans !== undefined) await repository.setIbans(tx, id, ibanRows(parsed.data.ibans, at), at);
      const row = await repository.findCounterparty(tx, id);
      if (row === null) throw notFound();
      return view(row);
    });
  }

  // POST /companies/{companyId}/counterparties/{counterpartyId}/vies-check with Idempotency-Key (К9, К10). VIES is asked
  // outside a transaction (ADR-002 §6): a short one reads the counterparty, then VIES (at most 5 seconds), then another
  // short one keeps the answer in vies_checks. No answer is 503 and keeps nothing; no VAT number is 422.
  async checkVies(user: AuthUser, companyId: string, id: string, key: string): Promise<unknown> {
    const context = { userId: user.id, companyId };
    const request = { key, action: `POST /companies/${companyId}/counterparties/${id}/vies-check`, body: {}, companyId };
    const read = await this.db.withCompanyTx(context, async (tx) => {
      const stored = await storedAnswer(tx, { ...request, at: this.clock.now() }, 201);
      if (stored !== null) return { stored: stored.body };
      const row = await repository.findCounterparty(tx, id);
      if (row === null) throw notFound();
      if (row.vatNumber === null) {
        throw new AppError({ code: 'VAT_NUMBER_MISSING', status: 422, message: COUNTERPARTY_MESSAGES.vatNumberMissing });
      }
      return { vatNumber: row.vatNumber };
    });
    if ('stored' in read) return read.stored;

    const answer = await this.vies.lookup(read.vatNumber);
    if (answer.status === 'unavailable') {
      throw new AppError({ code: 'VIES_UNAVAILABLE', status: 503, message: COUNTERPARTY_MESSAGES.viesUnavailable });
    }
    const checkedAt = this.clock.now();
    const check: ViesCheck = {
      valid: answer.status === 'found',
      checkedAt: checkedAt.toISOString(),
      vatNumber: read.vatNumber,
      returnedName: answer.status === 'found' ? answer.name : null,
    };
    return this.db.withCompanyTx(context, (tx) =>
      withIdempotency(tx, { ...request, at: checkedAt }, 201, async () => {
        await repository.insertViesCheck(tx, {
          id: uuidV7(checkedAt.getTime()),
          counterpartyId: id,
          vatNumber: check.vatNumber,
          checkedAt,
          valid: check.valid,
          returnedName: check.returnedName,
        });
        return check;
      }),
    );
  }
}
