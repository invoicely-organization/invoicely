import { ConflictException, Injectable } from '@nestjs/common';
import type { FieldError } from '@invoicely/shared';
import { checkStartDate, START_DATE_ISSUES, VALIDATION_FAILED_MESSAGE } from '@invoicely/shared';
import { firstFiscalYear, sofiaDate } from '@invoicely/domain/calendar';
import { isValidEik, vatNumberOf } from '@invoicely/domain/vat';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { Jobs } from '../../common/jobs/index.js';
import { ViesClient } from '../../common/registry/index.js';
import { ChartService } from '../chart/index.js';
import { PeriodsService } from '../periods/index.js';
import { type CompanyAccessRole, noCompanyAccess, WorkspacesService, workspacesQueries } from '../workspaces/index.js';
import { CompanyRecords } from './companies.records.js';
import * as repository from './companies.repository.js';

export type CompanyFields = repository.CompanyFields;
export type CompanyChange = repository.CompanyChange;

export interface NewCompany extends CompanyFields {
  readonly eik: string;
  readonly startDate: string;
  // "Регистрирана на" (INV-83): optional, for a brand new company; not after the start date.
  readonly registeredOn: string | null;
}

export interface CompanyView extends CompanyFields {
  readonly id: string;
  readonly workspaceId: string;
  readonly eik: string;
  readonly startDate: string;
  readonly registeredOn: string | null;
  // The company has records, so its start date does not change (INV-83 К8).
  readonly startDateLocked: boolean;
  readonly version: number;
  readonly role: CompanyAccessRole | null;
  readonly updatedAt: string;
  readonly updatedBy: { readonly id: string; readonly fullName: string };
}

// GET /registry/eik/{eik} (ADR-002 §9): the check digit and the data of VIES. `vies` is null for an invalid ЕИК (VIES is
// not asked); `vatNumber` is BG + ЕИК when VIES knows the company (INV-82 К2).
export interface EikLookup {
  readonly eik: string;
  readonly valid: boolean;
  readonly vatNumber: string | null;
  readonly vies:
    | { readonly status: 'found'; readonly name: string | null; readonly address: string | null }
    | { readonly status: 'not_found' | 'unavailable' }
    | null;
}

const POSTAL_CODE_BG = /^\d{4}$/;

// К7: the ЕИК is already a company of the workspace: 409 ("дубликат", ADR-002 §8) in the error format of the contract,
// with the company in details.companyId for the link. The routes of companies are M1 routes outside the registry; the
// code of this answer goes into ERROR_CODES with the "Договор" task that registers them, so packages/shared is not
// changed here. The web reads the status and details.companyId, not the code.
function alreadyInWorkspace(companyId: string): ConflictException {
  return new ConflictException({
    error: { code: 'COMPANY_ALREADY_IN_WORKSPACE', message: 'Фирмата вече е в кантората', details: { companyId } },
  });
}

function view(row: repository.CompanyRow, role: CompanyAccessRole | null, startDateLocked: boolean): CompanyView {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    eik: row.eik,
    name: row.name,
    vatNumber: row.vatNumber,
    vatRegisteredFrom: row.vatRegisteredFrom,
    street: row.street,
    streetNo: row.streetNo,
    city: row.city,
    postalCode: row.postalCode,
    region: row.region,
    country: row.country,
    phone: row.phone,
    email: row.email,
    hasEmployees: row.hasEmployees,
    startDate: row.startDate,
    registeredOn: row.registeredOn,
    startDateLocked,
    version: row.version,
    role,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: { id: row.updatedById, fullName: row.updatedByName ?? '' },
  };
}

// The rules of the table of "Какво правим" that need more than one field: the VAT number is BG + ЕИК, and a
// Bulgarian postal code has 4 digits. A wrong field is 400 VALIDATION_FAILED with the field (ADR-002 §8).
function checkFields(eik: string, fields: Pick<CompanyFields, 'vatNumber' | 'postalCode' | 'country'>): void {
  const wrong: FieldError[] = [];
  if (fields.vatNumber !== null && fields.vatNumber !== vatNumberOf(eik)) {
    wrong.push({ path: 'vatNumber', code: 'VAT_NUMBER_NOT_BG_EIK', message: 'ДДС номерът е BG и ЕИК-ът' });
  }
  if (fields.country === 'BG' && fields.postalCode !== null && !POSTAL_CODE_BG.test(fields.postalCode)) {
    wrong.push({ path: 'postalCode', code: 'INVALID_POSTAL_CODE', message: 'Пощенският код е 4 цифри' });
  }
  if (wrong.length > 0) {
    throw new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields: wrong } });
  }
}

// The rules of "Дата на старт" and "Регистрирана на" (INV-83 К8, К9, К10; packages/shared company-start): a company
// with records keeps its start date (422 START_DATE_LOCKED; ADR-005 §1, ADR-002 §9); a date against the limits is 400
// VALIDATION_FAILED with the field and the text of the screen.
function checkStart(input: Parameters<typeof checkStartDate>[0]): void {
  const issues = checkStartDate(input);
  if (issues.includes('START_DATE_LOCKED')) {
    throw new AppError({ code: 'START_DATE_LOCKED', status: 422, message: START_DATE_ISSUES.START_DATE_LOCKED.message });
  }
  if (issues.length > 0) {
    const fields: FieldError[] = issues.map((code) => ({
      path: START_DATE_ISSUES[code].field,
      code,
      message: START_DATE_ISSUES[code].message,
    }));
    throw new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields } });
  }
}

@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly workspaces: WorkspacesService,
    private readonly vies: ViesClient,
    private readonly chart: ChartService,
    private readonly periods: PeriodsService,
    private readonly records: CompanyRecords,
    private readonly jobs: Jobs,
  ) {}

  // POST /workspaces/{workspaceId}/companies (ADR-002 §5, §8): in one transaction the company and the accesses of the
  // creator and every member (ADR-004 т. 3), then, in the context of the new company, its chart of accounts from the
  // template, its months from the start date and its fiscal year (INV-83; ADR-005 §1): when one of them fails, the
  // company is not created. The ЕИК once in the workspace (К7: 409 with the company); the same key and body return
  // the first answer (К11). Only a member of the workspace creates (403).
  async create(user: AuthUser, workspaceId: string, input: NewCompany, key: string): Promise<unknown> {
    checkFields(input.eik, input);
    const at = this.clock.now();
    checkStart({ startDate: input.startDate, registeredOn: input.registeredOn, today: sofiaDate(at) });
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.workspaces.assertMember(tx, workspaceId);
      const action = `POST /workspaces/${workspaceId}/companies`;
      return withIdempotency(tx, { key, action, body: input, at }, 201, async () => {
        await repository.lockEik(tx, workspaceId, input.eik);
        const existing = await repository.findIdByEik(tx, workspaceId, input.eik);
        if (existing !== null) {
          throw alreadyInWorkspace(existing);
        }
        const id = uuidV7(at.getTime());
        // ADR-002 §5: the rows of the new company and their audit are in its context.
        const companyTx = await tx.enterCompany(id);
        await repository.insertCompany(tx, { ...input, id, workspaceId, at });
        await this.workspaces.grantAccessToNewCompany(tx, { id, workspaceId }, at);
        await this.chart.createForCompany(companyTx);
        await this.periods.createForCompany(
          companyTx,
          input.startDate,
          firstFiscalYear(input.startDate, input.registeredOn).startDate,
        );
        // INV-84: the checks of the new company, sent in the transaction that creates it (ADR-010). INV-86 К10: its
        // deadlines and tasks too, without waiting for the night (ADR-002 §5; ADR-010 "Една точка пуска проверките"); a
        // refused save leaves neither in the queue.
        await this.jobs.enqueueChecks(companyTx, null, 'company.created');
        await this.jobs.enqueueCompanyRefresh(companyTx, user.id);
        const row = await repository.findCompany(tx, id);
        if (row === null) throw noCompanyAccess();
        return view(row, 'accountant', false);
      });
    });
  }

  // GET /companies/{companyId}: the company with the role of the user in it (ADR-002 §9); the guard checked the access.
  async get(user: AuthUser, companyId: string): Promise<CompanyView> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findCompany(tx, companyId);
      if (row === null) throw noCompanyAccess();
      return view(row, await workspacesQueries.companyRole(tx, companyId), await this.records.exist(tx));
    });
  }

  // PATCH /companies/{companyId}: the changed fields with the version the user saw (ADR-002 §8). Another version is 409
  // VERSION_CONFLICT with the company as it is now, and who changed it when (К10); nothing of the colleague is lost.
  // A new start date (INV-83 К7, К8, К12; ADR-005 §1) is taken only while the company has no records (else 422); the
  // months and the fiscal year are then made again in the same transaction, after the change of the row has passed the
  // version check, so of two changes at once only one makes them.
  async update(
    user: AuthUser,
    companyId: string,
    change: { fields: CompanyChange; version: number },
  ): Promise<CompanyView> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const before = await repository.findCompany(tx, companyId);
      if (before === null) throw noCompanyAccess();
      checkFields(before.eik, { ...before, ...change.fields });
      const at = this.clock.now();
      const hasRecords = await this.records.exist(tx);
      const startDate = change.fields.startDate;
      const newStart = startDate !== undefined && startDate !== before.startDate;
      if (newStart) {
        checkStart({ startDate, registeredOn: before.registeredOn, today: sofiaDate(at), hasRecords });
      }
      const updated = await repository.updateCompany(tx, { ...change, at });
      if (updated && newStart) {
        await this.periods.recreateForCompany(tx, startDate, firstFiscalYear(startDate, before.registeredOn).startDate);
      }
      const row = await repository.findCompany(tx, companyId);
      if (row === null) throw noCompanyAccess();
      const role = await workspacesQueries.companyRole(tx, companyId);
      if (!updated) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: 'Фирмата е променена от друг. Твоите промени не са записани.',
          details: { current: view(row, role, hasRecords) },
        });
      }
      // INV-84: the checks of the company after the change, in its transaction; a refused save leaves no job (ADR-010).
      await this.jobs.enqueueChecks(tx, null, 'company.updated');
      return view(row, role, hasRecords);
    });
  }

  // GET /registry/eik/{eik}: the check digit first; VIES only for a valid ЕИК, and its failure or silence is an answer
  // too (К3, К4: the form goes on by hand).
  async lookupEik(eik: string): Promise<EikLookup> {
    if (!isValidEik(eik)) return { eik, valid: false, vatNumber: null, vies: null };
    const vies = await this.vies.lookupBg(eik);
    return { eik, valid: true, vatNumber: vies.status === 'found' ? vatNumberOf(eik) : null, vies };
  }
}
