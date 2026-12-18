import { Injectable } from '@nestjs/common';
import {
  COUNTERPARTIES_PAGE_SIZE,
  COUNTERPARTY_MESSAGES,
  type Counterparty,
  type CounterpartyChanges,
  type NewCounterparty,
  type ViesCheck,
  counterpartyAfterChanges,
  counterpartyIdTypeOf,
  counterpartyTypeOf,
  createCounterpartySchema,
  searchTermsOf,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { storedAnswer, withIdempotency } from '../../common/idempotency/index.js';
import { ViesClient } from '../../common/registry/index.js';
import { afterIdOfCursor, validationFailedOf } from '../../common/validation/index.js';
import { workspacesQueries } from '../workspaces/index.js';
import { forSuppliers, lastViesCheckOf } from './counterparties.queries.js';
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
// server.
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

// New rows of the IBANs of a counterparty (ids made by the application).
function ibanRows(ibans: readonly string[], at: Date): { id: string; iban: string }[] {
  return ibans.map((iban) => ({ id: uuidV7(at.getTime()), iban }));
}

// The supplier of a confirmed expense, as its document prints it.
export interface ExpenseSupplier {
  readonly name: string;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  // Always there: the rule of the expense confirms none without it.
  readonly country: string;
  readonly iban: string | null;
  // The address as the person saw it in the form of the expense, in the parts a counterparty keeps it in.
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
}

const EIK = /^\d{9}(\d{4})?$/;
const VAT_NUMBER = /^[A-Z]{2}[A-Z0-9]{2,12}$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

// The supplier of an expense as a counterparty. A document prints what it prints, so a number is taken only where a
// counterparty of that kind keeps it and in the form its column takes: the ЕИК of a Bulgarian company, the VAT number
// of a company of the EU, and the number of a company outside the EU as its registration number. The country is the
// one the person chose: it is never taken for Bulgaria. What does not fit stays only in the expense. The
// address is the one of the form of the expense, part by part.
function fieldsOfSupplier(s: ExpenseSupplier): repository.CounterpartyFields {
  const { country } = s;
  const type = counterpartyTypeOf({ isPerson: false, country });
  const eik = type === 'bg_company' && s.eik !== null && EIK.test(s.eik) ? s.eik : null;
  const vatNumber = type !== 'non_eu_company' && s.vatNumber !== null && VAT_NUMBER.test(s.vatNumber) ? s.vatNumber : null;
  const registrationNumber = type === 'non_eu_company' ? (s.eik ?? s.vatNumber) : null;
  return {
    name: s.name,
    nameLatin: null,
    eik,
    vatNumber,
    idType: counterpartyIdTypeOf({ type, vatNumber, registrationNumber }),
    registrationNumber,
    country,
    // The address in the parts the form of the expense showed: the rule of the expense let no postal code through
    // that a Bulgarian counterparty is not kept with.
    street: s.street,
    streetNumber: s.streetNumber,
    city: s.city,
    postalCode: s.postalCode,
    region: s.region,
    isPerson: false,
    relatedPartyFrom: null,
    relatedPartyTo: null,
  };
}

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: COUNTERPARTY_MESSAGES.notFound });
}

// The company has a counterparty with the ЕИК or the VAT number: 409 with its id, for the link to it.
function alreadyExists(existingId: string): AppError {
  return new AppError({ code: 'COUNTERPARTY_EXISTS', status: 409, message: COUNTERPARTY_MESSAGES.exists, details: { existingId } });
}

// The counterparties of a company: the only writer of counterparties,
// counterparty_ibans and vies_checks (ADR-0004). Each scenario is one transaction of the company; every
// write first waits for the one before it on the same company, so one ЕИК or VAT number stays once. The rules of the
// fields are those of the contract, the same the mocks of the web use.
@Injectable()
export class CounterpartiesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly vies: ViesClient,
  ) {}

  // GET /companies/{companyId}/counterparties: by name, 100 a page; `q` by `searchTermsOf`, as `counterpartyMatches`.
  async list(
    user: AuthUser,
    companyId: string,
    query: { q?: string | undefined; cursor?: string | undefined },
  ): Promise<{ items: Counterparty[]; nextCursor: string | null }> {
    const afterId = afterIdOfCursor(query.cursor);
    const terms = searchTermsOf(query.q ?? '');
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

  // POST /companies/{companyId}/counterparties with Idempotency-Key: the counterparty and its IBANs;
  // a ЕИК or VAT number the company has is 409.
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

  // The supplier of an expense that is being confirmed becomes a counterparty of the company (ADR-0004: only then),
  // inside the transaction of the confirmation; the id of the counterparty. A supplier the company has by then (two
  // confirmations at the same time wait for each other here) is that counterparty: no second one is made.
  async addSupplier(tx: CompanyTx, supplier: ExpenseSupplier, at: Date): Promise<string> {
    await repository.lockCounterparties(tx);
    const [known] = await forSuppliers(tx, [supplier]);
    if (known !== null && known !== undefined) return known.id;
    const id = uuidV7(at.getTime());
    await repository.insertCounterparty(tx, { id, at, fields: fieldsOfSupplier(supplier) });
    const iban = supplier.iban?.replace(/\s+/g, '').toUpperCase() ?? '';
    if (IBAN.test(iban)) await repository.setIbans(tx, id, ibanRows([iban], at), at);
    return id;
  }

  // PATCH /companies/{companyId}/counterparties/{counterpartyId} with the version the user saw: another
  // version is 409 VERSION_CONFLICT with the counterparty as it is now, who changed it and when. The rules between
  // the fields are checked on the counterparty after the change (`counterpartyAfterChanges`); `ibans` is the
  // whole new list.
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
            changedBy: { id: before.updatedById, name: (await workspacesQueries.userName(tx, before.updatedById)) ?? '' },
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

  // POST /companies/{companyId}/counterparties/{counterpartyId}/vies-check with Idempotency-Key. VIES is asked
  // outside a transaction: a short one reads the counterparty, then VIES (at most 5 seconds), then another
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
