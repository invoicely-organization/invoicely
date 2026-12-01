// The tables of module companies (ADR-011): so far `companies` (INV-82), `bank_accounts` (INV-92) and
// `company_transfers` (INV-87). Columns: ADR-003 §3 and §21, ADR-012 §1 т. 4 (the address in parts, phone and email for
// SAF-T). The other tables of the module (vehicles, company_vat_regimes) come with their tasks. RLS, the grants and the
// audit trigger are in the SQL migrations.
import { COMPANY_TRANSFER_STATUSES, CURRENCIES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, jsonb, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf } from '../app-schema.js';
import { chartAccounts } from '../chart/schema.js';
import { users, workspaces } from '../workspaces/schema.js';

// "Фирма" (Речник): the client company whose books the workspace keeps. One ЕИК once in a workspace; the same ЕИК in
// another workspace is allowed (INV-82 К7, К8).
export const companies = app.table(
  'companies',
  {
    ...editableRowColumns(),
    // Who made the last change; with updated_at it is the "кой и кога" of a 409 VERSION_CONFLICT (ADR-001 §11).
    updatedBy: uuid('updated_by'),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    eik: text('eik').notNull(),
    name: text('name').notNull(),
    vatNumber: text('vat_number'),
    vatRegisteredFrom: date('vat_registered_from', { mode: 'string' }),
    street: text('street'),
    streetNo: text('street_no'),
    city: text('city'),
    postalCode: text('postal_code'),
    region: text('region'),
    // ISO 3166-1 alpha-2 (ADR-003 §3), BG by default.
    country: text('country').notNull().default('BG'),
    phone: text('phone'),
    email: text('email'),
    // "Дата на старт" (Речник): from when the platform keeps the books of the company.
    startDate: date('start_date', { mode: 'string' }).notNull(),
    // "Регистрирана на" (INV-83; ADR-003 §3): optional, for a brand new company; the first fiscal year starts on it
    // when it is in the year of the start date (ADR-005 §1).
    registeredOn: date('registered_on', { mode: 'string' }),
    // The end of the VAT registration (ADR-003 §3): the last VAT month is the month of this day (INV-86 К5).
    vatDeregisteredAt: date('vat_deregistered_at', { mode: 'string' }),
    // The settings of the company (ADR-003 §3). `hasEmployees`: "Има служители", on by default; it brings the
    // deadlines of обр. 1 и обр. 6 and the reminder of Приложение 9 (INV-86 К6, К7).
    settings: jsonb('settings').notNull().default({ hasEmployees: true }),
  },
  (t) => [
    unique('companies_workspace_id_eik_key').on(t.workspaceId, t.eik),
    index('companies_workspace_id_idx').on(t.workspaceId),
    check('companies_eik_check', sql`${sql.identifier(t.eik.name)} ~ '^[0-9]{9}([0-9]{4})?$'`),
    check('companies_country_check', sql`${sql.identifier(t.country.name)} ~ '^[A-Z]{2}$'`),
    check('companies_registered_on_check', sql`${sql.identifier(t.registeredOn.name)} <= ${sql.identifier(t.startDate.name)}`),
    check('companies_name_check', sql`length(${sql.identifier(t.name.name)}) between 1 and 200`),
    check('companies_settings_check', sql`jsonb_typeof(${sql.identifier(t.settings.name)} -> 'hasEmployees') = 'boolean'`),
    check(
      'companies_vat_deregistered_at_check',
      sql`${sql.identifier(t.vatDeregisteredAt.name)} is null or ${sql.identifier(t.vatDeregisteredAt.name)} >= ${sql.identifier(t.vatRegisteredFrom.name)}`,
    ),
  ],
);

// "Банкова сметка" (Речник; in the code BankAccount): an account of the company in a bank (INV-92; ADR-003 §3). The IBAN
// without spaces and in capitals, once in a company; it and the currency do not change after the save. Each account
// points to its own sub-account of 503 (euro) or 504 (another currency) in the chart of the company. Exactly one
// account of a company is the default when it has any: the partial unique index keeps "at most one", the service of
// companies keeps "one" (the first account is the default; the removal of the default gives it to the oldest).
export const bankAccounts = app.table(
  'bank_accounts',
  {
    ...editableRowColumns(),
    // Who made the last change; with updated_at it is the "кой и кога" of a 409 VERSION_CONFLICT (ADR-001 §11).
    updatedBy: uuid('updated_by'),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    iban: text('iban').notNull(),
    currency: text('currency').notNull().default('EUR'),
    chartAccountId: uuid('chart_account_id')
      .notNull()
      .references(() => chartAccounts.id),
    // The code of the bank of a Bulgarian IBAN (characters 5 to 8); empty for a foreign IBAN.
    bankCode: text('bank_code'),
    // The name of the bank: from the code for BG, typed by hand otherwise, changed later (ADR-003 §3 has no column for
    // it; the task asks for one).
    bankName: text('bank_name').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [
    unique('bank_accounts_company_id_iban_key').on(t.companyId, t.iban),
    unique('bank_accounts_chart_account_id_key').on(t.chartAccountId),
    uniqueIndex('bank_accounts_one_default_idx').on(t.companyId).where(sql`${sql.identifier(t.isDefault.name)}`),
    check('bank_accounts_iban_check', sql`${sql.identifier(t.iban.name)} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    check('bank_accounts_currency_check', oneOf(t.currency, CURRENCIES)),
    check('bank_accounts_bank_code_check', sql`${sql.identifier(t.bankCode.name)} ~ '^[A-Z]{4}$'`),
    check('bank_accounts_bank_name_check', sql`length(${sql.identifier(t.bankName.name)}) between 1 and 200`),
  ],
);

// "Преместване на фирма" (Речник; ADR-004 S12; ADR-003 §3): the request of a member of the workspace of the company to
// move it into the workspace of the member with `to_email`, and its answer. One pending request per company (ADR-003
// "Ограничения"); a request is never deleted, so the history of the moves stays. `to_email` is the email as it was
// typed: the screen shows it ("Чака приемане от …", INV-87 К1). Who declined or cancelled, and when, is updated_by and
// updated_at; who accepted is accepted_by and accepted_at.
export const companyTransfers = app.table(
  'company_transfers',
  {
    ...editableRowColumns(),
    updatedBy: uuid('updated_by'),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    fromWorkspaceId: uuid('from_workspace_id')
      .notNull()
      .references(() => workspaces.id),
    toWorkspaceId: uuid('to_workspace_id')
      .notNull()
      .references(() => workspaces.id),
    toEmail: text('to_email').notNull(),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    acceptedBy: uuid('accepted_by').references(() => users.id),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    status: text('status', { enum: COMPANY_TRANSFER_STATUSES }).notNull().default('pending'),
  },
  (t) => [
    uniqueIndex('company_transfers_company_id_pending_key').on(t.companyId).where(sql`status = 'pending'`),
    index('company_transfers_company_id_idx').on(t.companyId),
    index('company_transfers_to_workspace_id_status_idx').on(t.toWorkspaceId, t.status),
    check('company_transfers_status_check', oneOf(t.status, COMPANY_TRANSFER_STATUSES)),
    check(
      'company_transfers_other_workspace_check',
      sql`${sql.identifier(t.fromWorkspaceId.name)} <> ${sql.identifier(t.toWorkspaceId.name)}`,
    ),
    check('company_transfers_to_email_check', sql`length(${sql.identifier(t.toEmail.name)}) between 3 and 254`),
    // Only an accepted request has who accepted it and when.
    check(
      'company_transfers_accepted_check',
      sql`(${sql.identifier(t.status.name)} = 'accepted') = (${sql.identifier(t.acceptedBy.name)} is not null and ${sql.identifier(t.acceptedAt.name)} is not null)`,
    ),
  ],
);
