// The tables of module companies (ADR-011): so far `companies` (INV-82). Columns: ADR-003 §3 and §21, ADR-012 §1 т. 4
// (the address in parts, phone and email for SAF-T). The other tables of the module (vehicles, bank_accounts,
// company_vat_regimes, company_transfers) come with their tasks. RLS, the grants and the audit trigger are in the SQL migrations.
import { sql } from 'drizzle-orm';
import { check, date, index, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns } from '../app-schema.js';
import { workspaces } from '../workspaces/schema.js';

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
