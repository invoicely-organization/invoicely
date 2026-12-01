// INV-143 "API: контрагенти с IBAN и проверка във VIES": helpers for its tests. The data is the made-up data of the
// task (ЕИК with a right check digit: 999000113, 999000120, 999000138) and the texts are those of the task and of the
// contract of INV-132 it names.
//
// Contract these tests assume (INV-132, packages/shared/src/api/counterparties.ts; ADR-002 §8, §9; ADR-003 §5):
// - GET /api/v1/companies/{companyId}/counterparties?q=&cursor= -> 200 { items, nextCursor }, by name (Cyrillic, then
//   Latin), 100 a page; POST the same address with Idempotency-Key -> 201 with the counterparty.
// - GET, PATCH .../counterparties/{counterpartyId} (PATCH with `version`) -> 200; POST .../{counterpartyId}/vies-check
//   with Idempotency-Key -> 201 { valid, checkedAt, vatNumber, returnedName }.
// - Tables app.counterparties (company_id, name, eik, vat_number, id_type, is_person, country, city, version),
//   app.counterparty_ibans (company_id, counterparty_id, iban) and app.vies_checks (company_id, counterparty_id,
//   vat_number, checked_at, valid, returned_name), as the table of the task names them.
// - Every answer passes the schema of its route in the registry of packages/shared (the task: "Всеки отговор в
//   тестовете минава през схемата си от packages/shared"); `expectContract` checks it with `responseIssues` of the
//   registry, the function `expectMatchesContract` of the api uses.
import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import type { PoolClient } from 'pg';
import { CompanyTx } from '../../apps/api/src/common/db/company-tx.ts';
import { describeIssues, responseIssues, routes } from '../../packages/shared/src/index.ts';
import { call, type Answer } from './companies';
import { inTx, query } from './db';
import type { Kantora } from './kantora';
import { personWithoutWorkspace, type Person } from './team';

// The counterparties of the task (К1, К2, К6, К9).
export const KLIENT_EDNO = {
  type: 'bg_company',
  name: 'Клиент Едно ООД',
  eik: '999000113',
  vatNumber: 'BG999000113',
  street: 'ул. Тестова',
  streetNumber: '5',
  postalCode: '1000',
  city: 'София',
  ibans: ['bg75 finv 9150 1012 3456 78'],
} as const;
export const KLIENT_EDNO_IBAN = 'BG75FINV91501012345678'; // К1: the IBAN without spaces, in capitals
export const KLIENT_DVE = { type: 'bg_company', name: 'Клиент Две ЕООД', eik: '999000120' } as const;
export const KUNDE = {
  type: 'eu_company',
  name: 'Kunde GmbH',
  country: 'DE',
  vatNumber: 'DE999000138',
  street: 'Teststraße',
  streetNumber: '1',
  city: 'Berlin',
  postalCode: '10115',
} as const;
// К2: a company of the EU without a VAT number, a company of the USA with a registration number, a person.
export const EU_WITHOUT_VAT = { type: 'eu_company', name: 'Client Test SARL', country: 'FR' } as const;
export const USA_WITH_NUMBER = { type: 'non_eu_company', name: 'Test Trading Inc', country: 'US', registrationNumber: '12-3456789' } as const;
export const PERSON = { type: 'person', name: 'Иван Тестов' } as const;

// The answers of the fake VIES (e2e/fixtures/vies.json): valid, not valid, an error, after 8 seconds.
export const VAT = {
  valid: 'DE999000138',
  invalid: 'DE999000152',
  error: 'DE999000161',
  slow: 'DE999000179',
} as const;

// The texts of the task and of the contract of INV-132 („Текстовете на грешките“).
export const CP = {
  exists: 'Контрагентът вече съществува', // К4
  viesUnavailable: 'VIES не отговаря, опитай пак', // К10
  vatNumberMissing: 'Контрагентът няма ДДС номер', // К10 (INV-132)
  invalidEik: 'Невалиден ЕИК', // К5 (INV-132)
  vatNumberNotBgEik: 'ДДС номерът трябва да е BG и ЕИК-ът', // К5 (INV-132)
  versionConflict: 'Контрагентът е променен от друг', // К7 (INV-132)
} as const;

export const counterpartiesPath = (companyId: string): string => `/companies/${companyId}/counterparties`;
export const counterpartyPath = (companyId: string, id: string): string => `${counterpartiesPath(companyId)}/${id}`;

export interface CounterpartyAnswer {
  id: string;
  type: string;
  idType: number;
  name: string;
  eik: string | null;
  vatNumber: string | null;
  registrationNumber: string | null;
  country: string;
  city: string | null;
  ibans: string[];
  lastViesCheck: { valid: boolean; checkedAt: string; returnedName: string | null } | null;
  version: number;
}

// The answer passes the schema of the route `name` of the registry for its status (a 2xx: the response schema; else
// the error format).
export function expectContract(name: string, answer: Answer): void {
  const route = routes.find((r) => r.name === name);
  if (route === undefined) throw new Error(`no route ${name} in the registry of packages/shared`);
  const issues = responseIssues(route, answer.status, answer.body);
  expect(issues, issues.length > 0 ? describeIssues(route, issues) : '').toEqual([]);
}

export function postCounterparty(token: string, companyId: string, body: unknown, key: string | null = randomUUID()): Promise<Answer> {
  return call(token, 'POST', counterpartiesPath(companyId), body, key === null ? {} : { 'Idempotency-Key': key });
}

// A counterparty made through the api (201), its answer.
export async function createCounterparty(token: string, companyId: string, body: unknown): Promise<CounterpartyAnswer> {
  const r = await postCounterparty(token, companyId, body);
  if (r.status !== 201) throw new Error(`creating a counterparty: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  expectContract('createCounterparty', r);
  return r.body as CounterpartyAnswer;
}

export function listCounterparties(token: string, companyId: string, params: Record<string, string> = {}): Promise<Answer> {
  const q = new URLSearchParams(params).toString();
  return call(token, 'GET', `${counterpartiesPath(companyId)}${q === '' ? '' : `?${q}`}`);
}

export function getCounterparty(token: string, companyId: string, id: string): Promise<Answer> {
  return call(token, 'GET', counterpartyPath(companyId, id));
}

export function patchCounterparty(token: string, companyId: string, id: string, body: unknown): Promise<Answer> {
  return call(token, 'PATCH', counterpartyPath(companyId, id), body);
}

export function checkVies(token: string, companyId: string, id: string, key: string | null = randomUUID()): Promise<Answer> {
  return call(token, 'POST', `${counterpartyPath(companyId, id)}/vies-check`, undefined, key === null ? {} : { 'Idempotency-Key': key });
}

export function itemsOf(a: Answer): CounterpartyAnswer[] {
  return ((a.body as { items?: CounterpartyAnswer[] } | null)?.items ?? []);
}

export function errorOf(a: Answer): { code?: string; message?: string; details?: Record<string, unknown> } {
  return (a.body as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error ?? {};
}

// The owner of one company (ADR-004 "Роли": `company_owner` only views), seeded as an accepted invitation of the owner
// leaves it: the user and his access to that company.
export async function seedCompanyOwner(k: Kantora, companyId: string, fullName: string, emailLocal: string): Promise<Person> {
  const p = await personWithoutWorkspace(fullName, emailLocal);
  await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [p.userId, p.email, fullName]);
    await c.query(
      `insert into app.company_access (id, created_by, company_id, user_id, role, granted_by)
       values (app.uuid_v7(), $1, $2, $3, 'company_owner', $1)`,
      [k.userId, companyId, p.userId],
    );
  });
  return p;
}

// The database ------------------------------------------------------------------------------------------------------

// `work` in a CompanyTx of the api (ADR-002 §5) as another module gets it from Database.withCompanyTx: role app_api (the
// role of DATABASE_URL) under RLS, and the same settings withCompanyTx makes (app.user_id, app.company_id,
// app.actor_kind, app.request_id, and app.workspace_id of the company). The client of support/db.ts is a client of pg;
// its interface there names only the method the seeds use, hence the cast.
export function inCompanyTx<T>(userId: string, companyId: string, work: (tx: CompanyTx) => Promise<T>): Promise<T> {
  return inTx(async (c) => {
    await c.query('set local role app_api');
    await c.query(
      `select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true),
              set_config('app.actor_kind', 'user', true), set_config('app.request_id', '', true)`,
      [userId, companyId],
    );
    await c.query(
      `select set_config('app.workspace_id',
              coalesce((select c.workspace_id::text from app.companies c where c.id = $1::uuid), ''), true)`,
      [companyId],
    );
    return work(new CompanyTx(c as unknown as PoolClient, userId, companyId));
  });
}

export interface CounterpartyRow {
  id: string;
  name: string;
  eik: string | null;
  vatNumber: string | null;
  idType: number;
  isPerson: boolean;
  country: string;
  city: string | null;
  version: number;
}

export function counterpartiesOf(companyId: string): Promise<CounterpartyRow[]> {
  return query<CounterpartyRow>(
    `select id::text as id, name, eik, vat_number as "vatNumber", id_type as "idType", is_person as "isPerson", country,
            city, version
       from app.counterparties where company_id = $1 order by id`,
    [companyId],
  );
}

export async function ibansOf(companyId: string, counterpartyId?: string): Promise<string[]> {
  const rows = await query<{ iban: string }>(
    `select iban from app.counterparty_ibans where company_id = $1 and ($2::uuid is null or counterparty_id = $2::uuid)
      order by iban`,
    [companyId, counterpartyId ?? null],
  );
  return rows.map((r) => r.iban);
}

export interface ViesCheckRow {
  counterpartyId: string;
  vatNumber: string;
  checkedAt: Date;
  valid: boolean;
  returnedName: string | null;
}

export function viesChecksOf(companyId: string): Promise<ViesCheckRow[]> {
  return query<ViesCheckRow>(
    `select counterparty_id::text as "counterpartyId", vat_number as "vatNumber", checked_at as "checkedAt", valid,
            returned_name as "returnedName"
       from app.vies_checks where company_id = $1 order by checked_at, id`,
    [companyId],
  );
}
