// The tables of module documents: `products`, the reference tables `document_kinds` and `vat_treatments` (the rows are
// packages/db/reference/document_kinds.json and vat_treatments.json), `documents` and `document_lines`. The foreign keys to the tables of other modules, RLS, the grants, the
// audit trigger and the triggers that keep an issued document are in the SQL migration, so this schema does not import
// the tables of another module.
import {
  COUNTERPARTY_TYPES,
  CURRENCIES,
  DOCUMENT_DIRECTIONS,
  DOCUMENT_KINDS,
  DOCUMENT_SOURCES,
  DOCUMENT_STATUSES,
  EXPENSE_REJECT_REASONS,
  FX_RATE_SOURCES,
  PAYMENT_METHODS,
  PRODUCT_CODE_MAX_LENGTH,
  PRODUCT_KINDS,
  PRODUCT_NAME_MAX_LENGTH,
  RATE_BASES,
  SERVICE_CN8_CODE,
  UNITS,
  VAT_CATEGORIES,
  VIES_KINDS,
} from '@invoicely/shared';
import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, foreignKey, index, integer, jsonb, numeric, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { app, editableRowColumns, oneOf, referenceColumns, rowColumns } from '../app-schema.js';

// A product: the goods or the service a line of an issued document points to, with the code and the unit SAF-T asks
// for. One code once in a company; the same code in another company is allowed. A product is never deleted: it is
// stopped (`is_active` false).
export const products = app.table(
  'products',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    // The code by the Combined Nomenclature: 8 digits, "00000000" for every service, none for goods without a code.
    cn8Code: text('cn8_code'),
    unitCode: text('unit_code').notNull(),
    // The price of a unit without VAT that a line takes when the product is chosen; numeric(18,4). In the currency of
    // `price_currency`: a line of a document in another currency does not take it.
    defaultUnitPrice: numeric('default_unit_price', { precision: 18, scale: 4 }),
    priceCurrency: text('price_currency').notNull().default('EUR'),
    // Stock is after v1: always false, no route writes it.
    isStock: boolean('is_stock').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [
    unique('products_company_id_code_key').on(t.companyId, t.code),
    // The key the lines of the documents point to: a link between tables of a company includes the company (ADR-0005).
    unique('products_company_id_id_key').on(t.companyId, t.id),
    check('products_code_check', sql`length(${sql.identifier(t.code.name)}) between 1 and ${sql.raw(String(PRODUCT_CODE_MAX_LENGTH))}`),
    check('products_name_check', sql`length(${sql.identifier(t.name.name)}) between 1 and ${sql.raw(String(PRODUCT_NAME_MAX_LENGTH))}`),
    check('products_kind_check', oneOf(t.kind, PRODUCT_KINDS)),
    check('products_cn8_code_check', sql`${sql.identifier(t.cn8Code.name)} ~ '^[0-9]{8}$'`),
    // A service without a code fails too: a CHECK passes on NULL, hence the coalesce.
    check(
      'products_service_cn8_code_check',
      sql`${sql.identifier(t.kind.name)} <> 'service' or coalesce(${sql.identifier(t.cn8Code.name)}, '') = ${sql.raw(`'${SERVICE_CN8_CODE}'`)}`,
    ),
    check('products_unit_code_check', oneOf(t.unitCode, UNITS.map((u) => u.code))),
    check('products_default_unit_price_check', sql`${sql.identifier(t.defaultUnitPrice.name)} >= 0`),
    check('products_price_currency_check', oneOf(t.priceCurrency, CURRENCIES)),
  ],
);

// Which documents a kind is for: the sales, the expenses, or both (an invoice is issued and received).
export const DOCUMENT_KIND_DIRECTIONS = [...DOCUMENT_DIRECTIONS, 'both'] as const;
export type DocumentKindDirection = (typeof DOCUMENT_KIND_DIRECTIONS)[number];

// A kind of document: a kind of DOCUMENT_KINDS of packages/shared with its title and the code of
// the column „Вид на документа“ of the VAT journals (ППЗДДС: 01 фактура, 03 кредитно известие). A document keeps the
// code of the version of its kind.
export const documentKinds = app.table(
  'document_kinds',
  {
    ...referenceColumns(),
    title: text('title').notNull(),
    direction: text('direction', { enum: DOCUMENT_KIND_DIRECTIONS }).notNull(),
    // Null for a kind that is in no VAT journal (a proforma).
    napDocTypeCode: text('nap_doc_type_code'),
  },
  (t) => [
    check('document_kinds_direction_check', oneOf(t.direction, DOCUMENT_KIND_DIRECTIONS)),
    check('document_kinds_nap_doc_type_code_check', sql`${sql.identifier(t.napDocTypeCode.name)} ~ '^[0-9]{2}$'`),
  ],
);

// Where the totals of a document come from: the sum of its lines for a sale,
// the printed ones for an expense.
export const TOTALS_SOURCES = ['lines', 'printed'] as const;

const PERIOD = "'^[0-9]{4}-(0[1-9]|1[0-2])$'";

function cents(name: string) {
  return bigint(name, { mode: 'number' }).notNull().default(0);
}

// A document: a sale or an expense. The sales invoices are written as a draft (`status` draft, with
// its `number`, which is changed freely), then the issued one (`status` ready with `issued_at`, `issued_by` and the
// snapshots of the two sides). After „Издай“ a trigger of the migration keeps the number, the dates, the snapshots, the totals and the PDF
// (after the issue the number is not touched, ADR-0001). The sums are in the currency of the document and in euro;
// today every document is in euro, so the two are equal.
export const documents = app.table(
  'documents',
  {
    ...editableRowColumns(),
    companyId: uuid('company_id').notNull(),
    direction: text('direction').notNull(),
    // An expense has no kind and no currency until its scan reads them or a person chooses them: neither is guessed.
    // A sale and a confirmed expense always have both (the check below).
    kind: text('kind'),
    // The code of the column „Вид на документа“ of the VAT journals, copied from the kind at the save.
    docTypeCode: text('doc_type_code'),
    number: text('number'),
    issueDate: date('issue_date', { mode: 'string' }),
    taxEventDate: date('tax_event_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    // The day an expense was received: the day of its upload, in Sofia, until a person changes it.
    receivedDate: date('received_date', { mode: 'string' }),
    vatPeriod: text('vat_period'),
    accountingPeriod: text('accounting_period'),
    accountingPeriodNote: text('accounting_period_note'),
    counterpartyId: uuid('counterparty_id'),
    counterpartySnapshot: jsonb('counterparty_snapshot'),
    issuerSnapshot: jsonb('issuer_snapshot'),
    currency: text('currency').default('EUR'),
    fxRate: numeric('fx_rate', { precision: 18, scale: 6 }),
    fxRateDate: date('fx_rate_date', { mode: 'string' }),
    fxRateSource: text('fx_rate_source'),
    // Which rate the sums in euro are made with: the one for the date of the tax event, or, of a note, the one of its
    // invoice (ADR-0006).
    fxRateBasis: text('fx_rate_basis').notNull().default('tax_event_date'),
    // The sums in the currency of the document. A document the company issues always has them; an expense has none
    // until the scan or a person gives them: no sum is not a sum of 0,00.
    netCents: bigint('net_cents', { mode: 'number' }).default(0),
    vatCents: bigint('vat_cents', { mode: 'number' }).default(0),
    grossCents: bigint('gross_cents', { mode: 'number' }).default(0),
    netEurCents: cents('net_eur_cents'),
    vatEurCents: cents('vat_eur_cents'),
    grossEurCents: cents('gross_eur_cents'),
    settledDocCents: cents('settled_doc_cents'),
    totalsSource: text('totals_source').notNull(),
    isSelfBilling: boolean('is_self_billing').notNull().default(false),
    status: text('status').notNull(),
    source: text('source').notNull(),
    fileId: uuid('file_id'),
    pdfFileId: uuid('pdf_file_id'),
    correctsDocumentId: uuid('corrects_document_id'),
    basedOnDocumentId: uuid('based_on_document_id'),
    // The void document this one was made in the place of (ЗДДС чл. 116, ал. 1).
    replacesDocumentId: uuid('replaces_document_id'),
    // Why a note the company issues is issued; printed on it.
    reason: text('reason'),
    // Of an expense: what it is for, in a word or two („Ресторант“, „Гориво“); not printed in the document.
    description: text('description'),
    // Of an expense: the IBAN of the supplier, when the document prints one.
    supplierIban: text('supplier_iban'),
    // Of an expense that is a note: the number and the date of the invoice it is to, as the note prints them.
    correctedNumber: text('corrected_number'),
    correctedIssueDate: date('corrected_issue_date', { mode: 'string' }),
    // Of an expense: what VIES said of its supplier, and for which ЕИК, VAT number and country it was asked.
    supplierCheck: jsonb('supplier_check'),
    // Of an expense: the warnings a person marked „Вярно е“, by the id of the problem.
    dismissedProblems: jsonb('dismissed_problems').notNull().default([]),
    // Of an expense: it was confirmed at some time. Such an expense is never deleted or moved to another company; it is
    // corrected or rejected.
    everConfirmed: boolean('ever_confirmed').notNull().default(false),
    // Of a rejected expense: why, one of the four reasons, and the text of the reason `other`.
    rejectReason: text('reject_reason'),
    rejectReasonText: text('reject_reason_text'),
    // Of an expense being scanned again after it was confirmed: the scan replaces none of its values, and only what it
    // read otherwise is flagged.
    compareScan: boolean('compare_scan').notNull().default(false),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: uuid('issued_by'),
    fieldSources: jsonb('field_sources').notNull().default({}),
    // The notes of the scan of an expense (GLOSSARY „Бележка“): what it could not read or doubts, each to a field or to
    // the whole expense.
    scanNotes: jsonb('scan_notes').notNull().default([]),
    // Of an expense: the pages of its file that are its own, from 1 (a file may hold several documents); none: every
    // page of the file.
    pageNumbers: integer('page_numbers').array(),
    // The text printed on an issued document, and the bank account it is paid to.
    note: text('note'),
    bankAccountId: uuid('bank_account_id'),
    // The day a person marked the issued document paid; none for an unpaid one. What is settled in money
    // (`settled_doc_cents`) is of the sector of the payments.
    paidOn: date('paid_on', { mode: 'string' }),
    // Why, when and by whom a document the company issues was made void.
    voidReason: text('void_reason'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedBy: uuid('voided_by'),
    // How a document the company issues is paid, and the number of the order of the client; both are printed on it.
    paymentMethod: text('payment_method'),
    orderReference: text('order_reference'),
    // The basis for not charging VAT a person wrote on a document they issue („Друго основание…“, ЗДДС чл. 114, ал. 1,
    // т. 12): printed for its lines whose treatment has no basis of its own.
    freeLegalBasis: text('free_legal_basis'),
  },
  (t) => [
    // The key the lines, the issued numbers and other documents point to (ADR-0005).
    unique('documents_company_id_id_key').on(t.companyId, t.id),
    foreignKey({ name: 'documents_corrects_document_fk', columns: [t.companyId, t.correctsDocumentId], foreignColumns: [t.companyId, t.id] }),
    foreignKey({ name: 'documents_based_on_document_fk', columns: [t.companyId, t.basedOnDocumentId], foreignColumns: [t.companyId, t.id] }),
    foreignKey({ name: 'documents_replaces_document_fk', columns: [t.companyId, t.replacesDocumentId], foreignColumns: [t.companyId, t.id] }),
    check('documents_direction_check', oneOf(t.direction, DOCUMENT_DIRECTIONS)),
    // A sale always has its sums; only an expense waits for them (no sum is not a sum of 0,00).
    check(
      'documents_sale_sums_check',
      sql`${sql.identifier(t.direction.name)} <> 'sale' or (${sql.identifier(t.netCents.name)} is not null and ${sql.identifier(t.vatCents.name)} is not null and ${sql.identifier(t.grossCents.name)} is not null)`,
    ),
    check('documents_kind_check', oneOf(t.kind, DOCUMENT_KINDS)),
    // Only an expense that is not confirmed waits for its kind and its currency.
    check(
      'documents_kind_currency_check',
      sql`(${sql.identifier(t.direction.name)} <> 'sale' and ${sql.identifier(t.status.name)} <> 'confirmed') or (${sql.identifier(t.kind.name)} is not null and ${sql.identifier(t.currency.name)} is not null)`,
    ),
    check('documents_status_check', oneOf(t.status, DOCUMENT_STATUSES)),
    check('documents_source_check', oneOf(t.source, DOCUMENT_SOURCES)),
    check('documents_totals_source_check', oneOf(t.totalsSource, TOTALS_SOURCES)),
    check('documents_fx_rate_source_check', oneOf(t.fxRateSource, FX_RATE_SOURCES)),
    check('documents_fx_rate_basis_check', oneOf(t.fxRateBasis, RATE_BASES)),
    check('documents_payment_method_check', oneOf(t.paymentMethod, PAYMENT_METHODS)),
    check('documents_doc_type_code_check', sql`${sql.identifier(t.docTypeCode.name)} ~ '^[0-9]{2}$'`),
    check('documents_currency_check', sql`${sql.identifier(t.currency.name)} ~ '^[A-Z]{3}$'`),
    check('documents_vat_period_check', sql`${sql.identifier(t.vatPeriod.name)} ~ ${sql.raw(PERIOD)}`),
    check('documents_accounting_period_check', sql`${sql.identifier(t.accountingPeriod.name)} ~ ${sql.raw(PERIOD)}`),
    // An issued document has its number, its dates, who issued it and the two snapshots.
    check(
      'documents_issued_check',
      sql`(${sql.identifier(t.issuedAt.name)} is null and ${sql.identifier(t.issuedBy.name)} is null) or (${sql.identifier(t.number.name)} is not null and ${sql.identifier(t.issueDate.name)} is not null and ${sql.identifier(t.taxEventDate.name)} is not null and ${sql.identifier(t.issuedBy.name)} is not null and ${sql.identifier(t.counterpartySnapshot.name)} is not null and ${sql.identifier(t.issuerSnapshot.name)} is not null)`,
    ),
    // A rejected expense has its reason, and no other document has one; only the reason `other` is said with a text.
    check('documents_reject_reason_check', sql`(${sql.identifier(t.direction.name)} = 'expense' and ${sql.identifier(t.status.name)} = 'rejected') = (${sql.identifier(t.rejectReason.name)} is not null)`),
    check('documents_reject_reason_value_check', oneOf(t.rejectReason, EXPENSE_REJECT_REASONS)),
    check('documents_reject_reason_text_check', sql`(${sql.identifier(t.rejectReason.name)} is not distinct from 'other') = (${sql.identifier(t.rejectReasonText.name)} is not null)`),
    check('documents_draft_check', sql`${sql.identifier(t.status.name)} <> 'draft' or ${sql.identifier(t.issuedAt.name)} is null`),
    // Only an issued document is paid.
    check('documents_paid_on_check', sql`${sql.identifier(t.paidOn.name)} is null or ${sql.identifier(t.issuedAt.name)} is not null`),
    // A void document the company issues has its reason, when and by whom; no other document has them.
    check(
      'documents_void_check',
      sql`(${sql.identifier(t.source.name)} = 'issued' and ${sql.identifier(t.status.name)} = 'void') = (${sql.identifier(t.voidReason.name)} is not null and ${sql.identifier(t.voidedAt.name)} is not null and ${sql.identifier(t.voidedBy.name)} is not null)`,
    ),
    // A void number that fills a gap (void and never issued) keeps the snapshot of its issuer.
    check(
      'documents_void_number_check',
      sql`not (${sql.identifier(t.source.name)} = 'issued' and ${sql.identifier(t.status.name)} = 'void' and ${sql.identifier(t.issuedAt.name)} is null) or ${sql.identifier(t.issuerSnapshot.name)} is not null`,
    ),
    // A document the company issues has its number of 10 digits from its draft on (ADR-0001), once in its sequence,
    // the drafts too: the invoices and the notes are one sequence, the proformas another.
    check('documents_issued_number_check', sql`${sql.identifier(t.source.name)} <> 'issued' or (${sql.identifier(t.number.name)} is not null and ${sql.identifier(t.number.name)} ~ '^[0-9]{10}$')`),
    uniqueIndex('documents_invoice_number_key')
      .on(t.companyId, t.number)
      .where(sql`${sql.identifier(t.source.name)} = 'issued' and ${sql.identifier(t.kind.name)} <> 'proforma'`),
    uniqueIndex('documents_proforma_number_key')
      .on(t.companyId, t.number)
      .where(sql`${sql.identifier(t.source.name)} = 'issued' and ${sql.identifier(t.kind.name)} = 'proforma'`),
    index('documents_company_id_vat_period_idx').on(t.companyId, t.vatPeriod),
    index('documents_company_id_accounting_period_idx').on(t.companyId, t.accountingPeriod),
    index('documents_company_id_status_idx').on(t.companyId, t.status),
    index('documents_company_id_counterparty_id_number_idx').on(t.companyId, t.counterpartyId, t.number),
  ],
);

// A line of a document: the VAT treatment is on the line only; the sum of the line in cents leads, the quantity and the
// price of a unit are numeric(18,4). A line of a sale has no VAT of its own (`vat_cents` stays 0): the VAT of a sale is
// worked out once for each treatment and kept in `document_vat_totals` (ADR-0006). `category_id`, `posting_rule_id` and `vehicle_id` get their foreign keys when the
// tables they point to come.
export const documentLines = app.table(
  'document_lines',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    documentId: uuid('document_id').notNull(),
    lineNo: integer('line_no').notNull(),
    description: text('description'),
    productId: uuid('product_id'),
    unitCode: text('unit_code'),
    quantity: numeric('quantity', { precision: 18, scale: 4 }),
    unitPrice: numeric('unit_price', { precision: 18, scale: 4 }),
    netCents: cents('net_cents'),
    vatCents: cents('vat_cents'),
    netEurCents: cents('net_eur_cents'),
    vatEurCents: cents('vat_eur_cents'),
    rateBp: integer('rate_bp'),
    categoryId: uuid('category_id'),
    vatTreatmentId: uuid('vat_treatment_id'),
    postingRuleId: uuid('posting_rule_id'),
    vehicleId: uuid('vehicle_id'),
    fieldSources: jsonb('field_sources').notNull().default({}),
    // „Запази като продукт при издаване“: a line of a draft typed with no product becomes a product at „Издай“.
    saveAsProduct: boolean('save_as_product').notNull().default(true),
  },
  (t) => [
    unique('document_lines_company_id_document_id_line_no_key').on(t.companyId, t.documentId, t.lineNo),
    foreignKey({ name: 'document_lines_document_fk', columns: [t.companyId, t.documentId], foreignColumns: [documents.companyId, documents.id] }),
    foreignKey({ name: 'document_lines_product_fk', columns: [t.companyId, t.productId], foreignColumns: [products.companyId, products.id] }),
    check('document_lines_line_no_check', sql`${sql.identifier(t.lineNo.name)} >= 1`),
    check('document_lines_unit_code_check', oneOf(t.unitCode, UNITS.map((u) => u.code))),
    check('document_lines_rate_bp_check', sql`${sql.identifier(t.rateBp.name)} between 0 and 10000`),
  ],
);

// The base and the VAT of a document for one VAT treatment (ADR-0006): the VAT is worked out once for each treatment,
// from the sum of the values of its lines, and kept here, not on the lines. In the currency of the document and in
// euro; the totals of the document are the sums of these rows. The rows of a draft are written again at every save; a
// trigger of the migration keeps those of an issued document.
export const documentVatTotals = app.table(
  'document_vat_totals',
  {
    ...rowColumns(),
    companyId: uuid('company_id').notNull(),
    documentId: uuid('document_id').notNull(),
    vatTreatmentId: uuid('vat_treatment_id').notNull(),
    // The rate of the treatment in basis points; empty for a supply without a rate on the document.
    rateBp: integer('rate_bp'),
    // A sale always has the four sums (the trigger of the migration keeps that). A line by rate of an expense has its
    // base and its VAT once a person or the scan gives them, and the sums in euro once it is confirmed: no sum is not
    // a sum of 0,00.
    netCents: bigint('net_cents', { mode: 'number' }).default(0),
    vatCents: bigint('vat_cents', { mode: 'number' }).default(0),
    netEurCents: bigint('net_eur_cents', { mode: 'number' }).default(0),
    vatEurCents: bigint('vat_eur_cents', { mode: 'number' }).default(0),
  },
  (t) => [
    unique('document_vat_totals_company_id_document_id_vat_treatment_id_key').on(t.companyId, t.documentId, t.vatTreatmentId),
    foreignKey({ name: 'document_vat_totals_document_fk', columns: [t.companyId, t.documentId], foreignColumns: [documents.companyId, documents.id] }),
    check('document_vat_totals_rate_bp_check', sql`${sql.identifier(t.rateBp.name)} between 0 and 10000`),
  ],
);

// The right to a tax credit a treatment gives; `none` for every sale.
export const VAT_CREDITS = ['full', 'none', 'partial'] as const;
export type VatCredit = (typeof VAT_CREDITS)[number];

// A VAT treatment: the rate, the ground printed on the document and where the line goes in the
// VAT return. `rate_bp` is in basis points, empty when the document carries no rate (without VAT or exempt) and 0 for a
// zero rate. `cells` holds the cell of the base (`base`) and of the tax (`vat`) of the return (ППЗДДС, Приложение 13);
// an empty object: the line writes nothing in the VAT return. `saft_tax_code` stays empty until the export of SAF-T.
// `en16931_category` is the VAT category of the treatment in an e-invoice (EN 16931, BT-151: the codes of UNCL5305) and
// `exemption_reason_code` the code of the reason it carries no VAT (BT-121: the code list VATEX); the text of the reason
// is `legal_basis`. `counterparty_types` are the kinds of counterparty a line may carry the treatment for; empty for a
// treatment no line of a document to a counterparty carries (the supplies to oneself).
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
    en16931Category: text('en16931_category', { enum: VAT_CATEGORIES }),
    exemptionReasonCode: text('exemption_reason_code'),
    counterpartyTypes: text('counterparty_types', { enum: COUNTERPARTY_TYPES }).array().notNull().default(sql`'{}'::text[]`),
  },
  (t) => [
    check('vat_treatments_rate_bp_check', sql`${sql.identifier(t.rateBp.name)} between 0 and 10000`),
    check('vat_treatments_credit_check', oneOf(t.credit, VAT_CREDITS)),
    check('vat_treatments_cells_check', sql`jsonb_typeof(${sql.identifier(t.cells.name)}) = 'object'`),
    check('vat_treatments_vies_kind_check', oneOf(t.viesKind, VIES_KINDS)),
    check('vat_treatments_en16931_category_check', oneOf(t.en16931Category, VAT_CATEGORIES)),
    check('vat_treatments_exemption_reason_code_check', sql`${sql.identifier(t.exemptionReasonCode.name)} ~ '^VATEX-[A-Z]{2}-[A-Z0-9/-]+$'`),
    check(
      'vat_treatments_counterparty_types_check',
      sql`${sql.identifier(t.counterpartyTypes.name)} <@ array[${sql.join(COUNTERPARTY_TYPES.map((v) => sql.raw(`'${v}'`)), sql.raw(', '))}]`,
    ),
  ],
);
