// The tables of module companies (ADR-011): so far `companies` (INV-82) and `company_transfers` (INV-87). Columns:
// ADR-003 §3 and §21, ADR-012 §1 т. 4 (the address in parts, phone and email for SAF-T). The other tables of the module
// (vehicles, bank_accounts, company_vat_regimes) come with their tasks. RLS, the grants and the audit trigger are in the
// SQL migrations.
import { COMPANY_TRANSFER_STATUSES } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf } from '../app-schema.js';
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
  },
  (t) => [
    unique('companies_workspace_id_eik_key').on(t.workspaceId, t.eik),
    index('companies_workspace_id_idx').on(t.workspaceId),
    check('companies_eik_check', sql`${sql.identifier(t.eik.name)} ~ '^[0-9]{9}([0-9]{4})?$'`),
    check('companies_country_check', sql`${sql.identifier(t.country.name)} ~ '^[A-Z]{2}$'`),
    check('companies_registered_on_check', sql`${sql.identifier(t.registeredOn.name)} <= ${sql.identifier(t.startDate.name)}`),
    check('companies_name_check', sql`length(${sql.identifier(t.name.name)}) between 1 and 200`),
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
