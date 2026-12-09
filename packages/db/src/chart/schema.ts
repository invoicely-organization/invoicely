// The tables of module chart (ADR-011) so far (INV-83): chart_templates, the chart of accounts of БАЛАНС with the kind
// and the code by НАП of every account (a reference table: ADR-006 §1, §2; ADR-003 §4; the rows are
// packages/db/reference/chart_templates.csv, INV-77 with the corrections of INV-79), and chart_accounts, the chart of
// one company, made from the template when the company is created (ADR-003 §9; ADR-012 §1 т. 1). INV-119:
// vat_treatments, the VAT treatments (a reference table; the rows are packages/db/reference/vat_treatments.json). RLS,
// the grants, the foreign keys and the audit trigger are in the SQL migrations.
import { CHART_ACCOUNT_TYPES, CHART_ANALYTICS, VIES_KINDS } from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf, referenceColumns } from '../app-schema.js';

// The code by the chart of НАП: 3 to 5 digits (ADR-003 §9).
const NAP_CODE = '^[0-9]{3,5}$';

export const chartTemplates = app.table(
  'chart_templates',
  {
    ...referenceColumns(),
    name: text('name').notNull(),
    // The code of the parent account in the template; empty for the accounts of БАЛАНС, which are all top level.
    parentCode: text('parent_code'),
    accountType: text('account_type', { enum: CHART_ACCOUNT_TYPES }).notNull(),
    napAccountCode: text('nap_account_code').notNull(),
    analytics: text('analytics', { enum: CHART_ANALYTICS }).notNull(),
  },
  (t) => [
    check('chart_templates_account_type_check', oneOf(t.accountType, CHART_ACCOUNT_TYPES)),
    check('chart_templates_analytics_check', oneOf(t.analytics, CHART_ANALYTICS)),
    check('chart_templates_nap_account_code_check', sql`${sql.identifier(t.napAccountCode.name)} ~ ${sql.raw(`'${NAP_CODE}'`)}`),
  ],
);

// "Сметка" (Речник; in the code ChartAccount): one chart per company. A sub-account takes the kind and the code by НАП
// of its parent (ADR-012 §1); an account with entries is archived (is_active = false), never deleted.
export const chartAccounts = app.table(
  'chart_accounts',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    parentId: uuid('parent_id'),
    accountType: text('account_type', { enum: CHART_ACCOUNT_TYPES }).notNull(),
    // Empty for an account without a match in the chart of НАП: a finding, not a refusal (ADR-003 §9).
    napAccountCode: text('nap_account_code'),
    analytics: text('analytics', { enum: CHART_ANALYTICS }).notNull().default('none'),
    isActive: boolean('is_active').notNull().default(true),
    // The technical account of the opening balances (ADR-003 §10).
    isTechnical: boolean('is_technical').notNull().default(false),
  },
  (t) => [
    unique('chart_accounts_company_id_code_key').on(t.companyId, t.code),
    index('chart_accounts_parent_id_idx').on(t.parentId),
    check('chart_accounts_account_type_check', oneOf(t.accountType, CHART_ACCOUNT_TYPES)),
    check('chart_accounts_analytics_check', oneOf(t.analytics, CHART_ANALYTICS)),
    check('chart_accounts_nap_account_code_check', sql`${sql.identifier(t.napAccountCode.name)} ~ ${sql.raw(`'${NAP_CODE}'`)}`),
  ],
);

// The right to a tax credit a treatment gives (ADR-003 §4 `credit`); `none` for every sale.
export const VAT_CREDITS = ['full', 'none', 'partial'] as const;
export type VatCredit = (typeof VAT_CREDITS)[number];

// "ДДС третиране" (ADR-003 §4; ADR-006 §1): the rate, the ground printed on the document and where the line goes in the
// VAT return. `rate_bp` is in basis points, empty when the document carries no rate (without VAT or exempt) and 0 for a
// zero rate. `cells` holds the cell of the base (`base`) and of the tax (`vat`) of the return (ППЗДДС, Приложение 13);
// an empty object: the line writes nothing in the VAT return. `saft_tax_code` stays empty until the export of SAF-T.
export const vatTreatments = app.table(
  'vat_treatments',
  {
    ...referenceColumns(),
    title: text('title').notNull(),
    legalBasis: text('legal_basis'),
    rateBp: integer('rate_bp'),
    credit: text('credit', { enum: VAT_CREDITS }).notNull(),
    cells: jsonb('cells').notNull(),
    requiresProtocol117: boolean('requires_protocol_117').notNull(),
    requiresVatNumber: boolean('requires_vat_number').notNull(),
    viesKind: text('vies_kind', { enum: VIES_KINDS }),
    saftTaxCode: text('saft_tax_code'),
  },
  (t) => [
    check('vat_treatments_rate_bp_check', sql`${sql.identifier(t.rateBp.name)} between 0 and 10000`),
    check('vat_treatments_credit_check', oneOf(t.credit, VAT_CREDITS)),
    check('vat_treatments_cells_check', sql`jsonb_typeof(${sql.identifier(t.cells.name)}) = 'object'`),
    check('vat_treatments_vies_kind_check', oneOf(t.viesKind, VIES_KINDS)),
  ],
);
