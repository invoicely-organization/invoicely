import { Injectable } from '@nestjs/common';
import type { Company, CompanyListItem, CompanyListQuery, EikLookup, FieldError, VatNumberLookup } from '@invoicely/shared';
import {
  BG_POSTAL_CODE,
  BG_POSTAL_CODE_MESSAGE,
  checkStartDate,
  EU_COUNTRIES,
  HOME_COUNTRY,
  START_DATE_ISSUES,
  VALIDATION_FAILED_MESSAGE,
  vatRegistrationIssue,
} from '@invoicely/shared';
import { isValidEik, vatNumberOf } from '@invoicely/domain/vat';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock, sofiaDate } from '../../common/clock/index.js';
import { Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { ViesClient } from '../../common/registry/index.js';
import { noCompanyAccess, noWorkspaceAccess, WorkspacesService, workspacesQueries } from '../workspaces/index.js';
import { listInWorkspace } from './companies.queries.js';
import { companyList } from './company-list.js';
import { CompanyRecords } from './companies.records.js';
import * as repository from './companies.repository.js';

export type CompanyFields = repository.CompanyFields;
export type CompanyChange = repository.CompanyChange;

export interface NewCompany extends CompanyFields {
  readonly eik: string;
  readonly startDate: string;
  // "Регистрирана на": optional, for a brand new company; not after the start date.
  readonly registeredOn: string | null;
}

// The answer of a company, by its schema of the contract (packages/shared, companies.ts).
export type CompanyView = Company;

// GET /registry/eik/{eik}: the check digit and the data of VIES. `vies` is null for an invalid ЕИК (VIES is
// not asked); `vatNumber` is BG + ЕИК when VIES knows the company. The form of the answer is the schema of
// the route in the registry of packages/shared.
export type { EikLookup };

// The ЕИК is already a company of the workspace: 409 with the company in details.companyId
// for the link.
function alreadyInWorkspace(companyId: string): AppError {
  return new AppError({
    code: 'COMPANY_ALREADY_IN_WORKSPACE',
    status: 409,
    message: 'Фирмата вече е в пространството',
    details: { companyId },
  });
}

function view(row: repository.CompanyRow, startDateLocked: boolean): CompanyView {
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
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: { id: row.updatedById, fullName: row.updatedByName ?? '' },
  };
}

// The rules of the table of "Какво правим" that need more than one field: the VAT number is BG + ЕИК, it goes with
// „ДДС регистрация от“ (vatRegistrationIssue), and a Bulgarian postal code has 4 digits. A wrong field is 400
// VALIDATION_FAILED with the field.
function checkFields(eik: string, fields: Pick<CompanyFields, 'vatNumber' | 'vatRegisteredFrom' | 'postalCode' | 'country'>): void {
  const wrong: FieldError[] = [];
  if (fields.vatNumber !== null && fields.vatNumber !== vatNumberOf(eik)) {
    wrong.push({ path: 'vatNumber', code: 'VAT_NUMBER_NOT_BG_EIK', message: 'ДДС номерът е BG и ЕИК-ът' });
  }
  const registration = vatRegistrationIssue(fields);
  if (registration !== null) wrong.push({ path: registration.path, code: 'VAT_REGISTRATION_INCOMPLETE', message: registration.message });
  if (fields.country === 'BG' && fields.postalCode !== null && !BG_POSTAL_CODE.test(fields.postalCode)) {
    wrong.push({ path: 'postalCode', code: 'INVALID_POSTAL_CODE', message: BG_POSTAL_CODE_MESSAGE });
  }
  if (wrong.length > 0) {
    throw new AppError({ code: 'VALIDATION_FAILED', status: 400, message: VALIDATION_FAILED_MESSAGE, details: { fields: wrong } });
  }
}

// The rules of "Дата на старт" and "Регистрирана на" (packages/shared company-start): a company with
// records keeps its start date (422 START_DATE_LOCKED); a date against the limits is 400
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
    private readonly records: CompanyRecords,
  ) {}

  // POST /workspaces/{workspaceId}/companies: in one transaction the company and the accesses the access rule gives
  // (every member with all companies). The ЕИК once in the workspace (409 with the company); the same key and body
  // return the first answer. Only a member with all companies creates (403).
  async create(user: AuthUser, workspaceId: string, input: NewCompany, key: string): Promise<unknown> {
    checkFields(input.eik, input);
    const at = this.clock.now();
    checkStart({ startDate: input.startDate, registeredOn: input.registeredOn, today: sofiaDate(at) });
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      const id = uuidV7(at.getTime());
      const access = await this.workspaces.newCompanyAccess(tx, user, workspaceId, id);
      const action = `POST /workspaces/${workspaceId}/companies`;
      return withIdempotency(tx, { key, action, body: input, at }, 201, async () => {
        await repository.lockEik(tx, workspaceId, input.eik);
        const existing = await repository.findIdByEik(tx, workspaceId, input.eik);
        if (existing !== null) {
          throw alreadyInWorkspace(existing);
        }
        // The rows of the new company and their audit are in its context.
        await tx.enterCompany(id);
        await repository.insertCompany(tx, { ...input, id, workspaceId, at });
        await access.grant(at);
        const row = await repository.findCompany(tx, id);
        if (row === null) throw noCompanyAccess();
        return view(row, false);
      });
    });
  }

  // GET /workspaces/{workspaceId}/companies?q=: every company of the workspace the user has an access to, by name,
  // with the people who have an access to it as the access rule lets him see them (names only). The one read across
  // the companies of a workspace (ADR-0005), in its own read-only transaction: RLS shows only the companies the user
  // has an access to, and the active accesses of the user are checked here once more. Not a member: 403.
  async list(user: AuthUser, workspaceId: string, query: CompanyListQuery): Promise<{ items: CompanyListItem[] }> {
    return this.db.withWorkspaceReadTx({ userId: user.id, workspaceId }, async (tx) => {
      if (!(await workspacesQueries.isMember(tx, workspaceId))) throw noWorkspaceAccess();
      const accessible = await workspacesQueries.accessibleCompanyIds(tx);
      const people = await this.workspaces.companyPeople(tx, user, workspaceId);
      const companies = (await listInWorkspace(tx, workspaceId)).map((c) => ({ ...c, people: [...(people.get(c.id) ?? [])] }));
      return { items: companyList(companies, accessible, query.q) };
    });
  }

  // GET /companies/{companyId}: the company; the guard checked the access.
  async get(user: AuthUser, companyId: string): Promise<CompanyView> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const row = await repository.findCompany(tx, companyId);
      if (row === null) throw noCompanyAccess();
      return view(row, await this.records.exist(tx));
    });
  }

  // PATCH /companies/{companyId}: the changed fields with the version the user saw. Another version is 409
  // VERSION_CONFLICT with the company as it is now, and who changed it when; nothing of the colleague is lost.
  // A new start date is taken only while the company has no records (else 422).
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
      const row = await repository.findCompany(tx, companyId);
      if (row === null) throw noCompanyAccess();
      if (!updated) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: 'Фирмата е променена от друг. Твоите промени не са записани.',
          details: { current: view(row, hasRecords) },
        });
      }
      return view(row, hasRecords);
    });
  }

  // GET /registry/eik/{eik}: the check digit first; VIES only for a valid ЕИК, and its failure or silence is an answer
  // too (the form goes on by hand).
  async lookupEik(eik: string): Promise<EikLookup> {
    if (!isValidEik(eik)) return { eik, valid: false, vatNumber: null, vies: null };
    const vies = await this.vies.lookupBg(eik);
    return { eik, valid: true, vatNumber: vies.status === 'found' ? vatNumberOf(eik) : null, vies };
  }

  // GET /registry/vat/{vatNumber}: a VAT number of another member state (its prefix, then 2 to 12 letters or digits) is
  // asked in VIES; any other text is not, and `vies` is null. VIES that fails or is silent is an answer too.
  async lookupVatNumber(text: string): Promise<VatNumberLookup> {
    const vatNumber = text.replace(/\s+/g, '').toUpperCase();
    const country = EU_COUNTRIES.find((one) => one.vatPrefix === vatNumber.slice(0, 2))?.code ?? null;
    if (country === null || country === HOME_COUNTRY || !/^[A-Z]{2}[A-Z0-9]{2,12}$/.test(vatNumber)) return { vatNumber, country: null, vies: null };
    return { vatNumber, country, vies: await this.vies.lookup(vatNumber) };
  }
}
