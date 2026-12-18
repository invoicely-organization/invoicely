import type { Currency, DocumentKind, FxRateSource, PaymentMethod, RateBasis, UnitCode } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The queries of module documents on its tables documents and document_lines for the documents the company issues,
// private to the module. RLS shows the rows of the company of the transaction
// only; every query also names the company. Every document here is a sale and made on the platform
// (`direction` sale, `source` issued). Its sums are kept in its currency and in euro, with the rate they were
// turned by (ADR-0006); of a document in euro the two are the same and there is no rate.

// A document is read by a user of the company, or by a job of the system for it (the PDF).
type ReadTx = CompanyTx | SystemCompanyTx;

// The status of a document that is issued and not posted yet (a sales document goes draft → ready).
const ISSUED = 'ready';
const DRAFT = 'draft';

export interface IssuedDocumentRow {
  readonly id: string;
  readonly kind: DocumentKind;
  // Of the database: draft, ready, posted, exported or void.
  readonly status: string;
  // 10 digits, from the draft on (ADR-0001).
  readonly number: string;
  readonly counterpartyId: string | null;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  // The day the document was marked paid; null for an unpaid one.
  readonly paidOn: string | null;
  // Why a void document is void; null for every other one.
  readonly voidReason: string | null;
  // The moment and the user of „Анулирай“ or „Анулирай номера“, the user as named now; null for a document that is
  // not void.
  readonly voidedAt: Date | null;
  readonly voidedById: string | null;
  readonly voidedByName: string | null;
  // Why a note is issued; null for an invoice and a proforma.
  readonly reason: string | null;
  // What the document points to: the invoice of a note, the proforma of an invoice made by one, the void document it
  // was made in the place of.
  readonly correctsDocumentId: string | null;
  readonly basedOnDocumentId: string | null;
  readonly replacesDocumentId: string | null;
  // How it is paid; a document made before the payment method is paid by bank.
  readonly paymentMethod: PaymentMethod;
  // The number of the order of the client.
  readonly orderReference: string | null;
  readonly bankAccountId: string | null;
  readonly note: string | null;
  // The basis for not charging VAT the person wrote („Друго основание…“).
  readonly freeLegalBasis: string | null;
  readonly currency: Currency;
  // The rate the sums in euro were made with: units of the currency for one euro as text with 6 decimals ("1.096800"),
  // the day it is of and its source. All null for a document in euro and for a draft whose currency has no rate yet.
  readonly fxRate: string | null;
  readonly fxRateDate: string | null;
  readonly fxRateSource: FxRateSource | null;
  // Which rate that is: the one for the date of the tax event, or, of a note, the one of its invoice.
  readonly rateBasis: RateBasis;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  // The sums in euro; of a draft in another currency without a rate they are 0.
  readonly netEurCents: number;
  readonly vatEurCents: number;
  readonly grossEurCents: number;
  readonly vatPeriod: string | null;
  readonly issuedAt: Date | null;
  readonly issuedById: string | null;
  readonly issuedByName: string | null;
  readonly pdfFileId: string | null;
  readonly counterpartySnapshot: unknown;
  readonly issuerSnapshot: unknown;
  readonly version: number;
}

// The sums are bigint in the database; a document is far below the 2^53 cents a number holds exactly.
const COLUMNS = `d.id::text as id, d.kind, d.status, d.number,
    d.counterparty_id::text as "counterpartyId",
    d.issue_date::text as "issueDate", d.tax_event_date::text as "taxEventDate", d.due_date::text as "dueDate",
    d.paid_on::text as "paidOn", d.void_reason as "voidReason", d.voided_at as "voidedAt", d.voided_by::text as "voidedById",
    (select coalesce(nullif(u.full_name, ''), u.email) from app.users u where u.id = d.voided_by) as "voidedByName", d.reason,
    d.corrects_document_id::text as "correctsDocumentId", d.based_on_document_id::text as "basedOnDocumentId",
    d.replaces_document_id::text as "replacesDocumentId",
    coalesce(d.payment_method, 'bank_transfer') as "paymentMethod", d.order_reference as "orderReference", d.bank_account_id::text as "bankAccountId", d.note, d.free_legal_basis as "freeLegalBasis", d.net_cents::float8 as "netCents",
    d.vat_cents::float8 as "vatCents", d.gross_cents::float8 as "grossCents", d.vat_period as "vatPeriod",
    d.currency, d.fx_rate::text as "fxRate", d.fx_rate_date::text as "fxRateDate", d.fx_rate_source as "fxRateSource",
    d.fx_rate_basis as "rateBasis",
    d.net_eur_cents::float8 as "netEurCents", d.vat_eur_cents::float8 as "vatEurCents", d.gross_eur_cents::float8 as "grossEurCents",
    d.issued_at as "issuedAt", d.issued_by::text as "issuedById",
    (select coalesce(nullif(u.full_name, ''), u.email) from app.users u where u.id = d.issued_by) as "issuedByName",
    d.pdf_file_id::text as "pdfFileId", d.counterparty_snapshot as "counterpartySnapshot",
    d.issuer_snapshot as "issuerSnapshot", d.version`;

const OURS = "d.company_id = $1 and d.direction = 'sale' and d.source = 'issued'";

export interface IssuedDocumentLineRow {
  readonly productId: string | null;
  readonly description: string;
  readonly unitCode: UnitCode;
  // numeric(18,4) as text without the zeros at the end ("10.0000" is "10"): never a float.
  readonly quantity: string;
  // Null on a line of a draft with no price written yet.
  readonly unitPrice: string | null;
  readonly vatTreatmentId: string;
  // „Запази като продукт при издаване“.
  readonly saveAsProduct: boolean;
  readonly rateBp: number | null;
  readonly netCents: number;
  // The value in euro: the value itself in a document in euro.
  readonly netEurCents: number;
}

// The base and the VAT of a document for one VAT treatment (`document_vat_totals`): the VAT is of the treatment, not of
// a line (ADR-0006). In the currency of the document and in euro: each is turned into euro by itself.
export interface DocumentVatTotalRow {
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
  readonly vatCents: number;
  readonly netEurCents: number;
  readonly vatEurCents: number;
}

// The document `id`; with `lock` its row is held until the end of the transaction, so of two „Издай“ at once the
// second sees the first.
export async function findIssuedDocument(tx: ReadTx, id: string, lock = false): Promise<IssuedDocumentRow | null> {
  const rows = await tx.query<IssuedDocumentRow>(
    `select ${COLUMNS} from app.documents d where ${OURS} and d.id = $2 ${lock ? 'for update of d' : ''}`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

export async function findLines(tx: ReadTx, documentId: string): Promise<IssuedDocumentLineRow[]> {
  return tx.query<IssuedDocumentLineRow>(
    `select l.product_id::text as "productId", coalesce(l.description, '') as description, l.unit_code as "unitCode",
            trim_scale(l.quantity)::text as quantity, trim_scale(l.unit_price)::text as "unitPrice",
            l.vat_treatment_id::text as "vatTreatmentId", l.save_as_product as "saveAsProduct", l.rate_bp as "rateBp", l.net_cents::float8 as "netCents",
            l.net_eur_cents::float8 as "netEurCents"
       from app.document_lines l
      where l.company_id = $1 and l.document_id = $2
      order by l.line_no`,
    [tx.companyId, documentId],
  );
}

// The sums of the document by VAT treatment, in the order the treatments first appear on its lines.
export async function findVatTotals(tx: ReadTx, documentId: string): Promise<DocumentVatTotalRow[]> {
  return tx.query<DocumentVatTotalRow>(
    `select t.vat_treatment_id::text as "vatTreatmentId", t.rate_bp as "rateBp", t.net_cents::float8 as "netCents",
            t.vat_cents::float8 as "vatCents", t.net_eur_cents::float8 as "netEurCents", t.vat_eur_cents::float8 as "vatEurCents"
       from app.document_vat_totals t
      where t.company_id = $1 and t.document_id = $2
      order by (select min(l.line_no) from app.document_lines l
                 where l.company_id = t.company_id and l.document_id = t.document_id
                   and l.vat_treatment_id = t.vat_treatment_id)`,
    [tx.companyId, documentId],
  );
}

// What a draft holds besides its lines.
export interface DraftFields {
  readonly kind: DocumentKind;
  readonly docTypeCode: string | null;
  readonly number: string;
  readonly counterpartyId: string | null;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly orderReference: string | null;
  readonly bankAccountId: string | null;
  readonly note: string | null;
  readonly freeLegalBasis: string | null;
  readonly currency: Currency;
  readonly fxRate: string | null;
  readonly fxRateDate: string | null;
  readonly fxRateSource: FxRateSource | null;
  readonly rateBasis: RateBasis;
  readonly reason: string | null;
  // Written when the draft is made and not changed after.
  readonly correctsDocumentId: string | null;
  readonly basedOnDocumentId: string | null;
  readonly replacesDocumentId: string | null;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  readonly netEurCents: number;
  readonly vatEurCents: number;
  readonly grossEurCents: number;
}

export async function insertDraft(tx: CompanyTx, draft: DraftFields & { readonly id: string; readonly at: Date }): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, doc_type_code, status, source,
        totals_source, counterparty_id, issue_date, tax_event_date, due_date, bank_account_id, note, net_cents,
        vat_cents, gross_cents, net_eur_cents, vat_eur_cents, gross_eur_cents, number, payment_method, order_reference,
        currency, fx_rate, fx_rate_date, fx_rate_source, reason, corrects_document_id, based_on_document_id,
        replaces_document_id, fx_rate_basis, free_legal_basis)
     values ($1, $2, $3, $2, $4, 'sale', $5, $6, '${DRAFT}', 'issued', 'lines', $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)`,
    [
      draft.id, draft.at, tx.userId, tx.companyId, draft.kind, draft.docTypeCode, draft.counterpartyId, draft.issueDate,
      draft.taxEventDate, draft.dueDate, draft.bankAccountId, draft.note, draft.netCents, draft.vatCents, draft.grossCents,
      draft.netEurCents, draft.vatEurCents, draft.grossEurCents, draft.number, draft.paymentMethod, draft.orderReference,
      draft.currency, draft.fxRate, draft.fxRateDate, draft.fxRateSource, draft.reason, draft.correctsDocumentId,
      draft.basedOnDocumentId, draft.replacesDocumentId, draft.rateBasis, draft.freeLegalBasis,
    ],
  );
}

// Writes the draft `id` again; false when it is not a draft at `version` any more.
export async function updateDraft(
  tx: CompanyTx,
  draft: DraftFields & { readonly id: string; readonly version: number; readonly at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents d
        set doc_type_code = $4, counterparty_id = $5, issue_date = $6, tax_event_date = $7, due_date = $8,
            bank_account_id = $9, note = $10, net_cents = $11, vat_cents = $12, gross_cents = $13, updated_at = $14,
            version = d.version + 1, number = $15, payment_method = $16, order_reference = $17, net_eur_cents = $18,
            vat_eur_cents = $19, gross_eur_cents = $20, currency = $21, fx_rate = $22, fx_rate_date = $23,
            fx_rate_source = $24, reason = $25, fx_rate_basis = $26, free_legal_basis = $27
      where ${OURS} and d.id = $2 and d.version = $3 and d.status = '${DRAFT}'
      returning d.id::text as id`,
    [
      tx.companyId, draft.id, draft.version, draft.docTypeCode, draft.counterpartyId, draft.issueDate, draft.taxEventDate,
      draft.dueDate, draft.bankAccountId, draft.note, draft.netCents, draft.vatCents, draft.grossCents, draft.at,
      draft.number, draft.paymentMethod, draft.orderReference, draft.netEurCents, draft.vatEurCents, draft.grossEurCents,
      draft.currency, draft.fxRate, draft.fxRateDate, draft.fxRateSource, draft.reason, draft.rateBasis, draft.freeLegalBasis,
    ],
  );
  return rows.length === 1;
}

// The lines of a draft are written whole: the ones it had go, the new ones come in their order.
export async function replaceLines(
  tx: CompanyTx,
  documentId: string,
  lines: readonly (IssuedDocumentLineRow & { readonly id: string })[],
  at: Date,
): Promise<void> {
  await tx.query('delete from app.document_lines where company_id = $1 and document_id = $2', [tx.companyId, documentId]);
  if (lines.length === 0) return;
  await tx.query(
    `insert into app.document_lines
       (id, created_at, created_by, company_id, document_id, line_no, description, product_id, unit_code, quantity,
        unit_price, vat_treatment_id, rate_bp, net_cents, net_eur_cents, save_as_product)
     select l.id, $3, $4, $1, $2, l.line_no, l.description, l.product_id, l.unit_code, l.quantity, l.unit_price,
            l.vat_treatment_id, l.rate_bp, l.net_cents, l.net_eur_cents, l.save_as_product
       from jsonb_to_recordset($5::jsonb) as l(
              id uuid, line_no integer, description text, product_id uuid, unit_code text, quantity numeric(18,4),
              unit_price numeric(18,4), vat_treatment_id uuid, rate_bp integer, net_cents bigint, net_eur_cents bigint,
              save_as_product boolean)`,
    [
      tx.companyId,
      documentId,
      at,
      tx.userId,
      JSON.stringify(
        lines.map((line, index) => ({
          id: line.id,
          line_no: index + 1,
          description: line.description,
          product_id: line.productId,
          unit_code: line.unitCode,
          quantity: line.quantity,
          unit_price: line.unitPrice,
          vat_treatment_id: line.vatTreatmentId,
          rate_bp: line.rateBp,
          net_cents: line.netCents,
          net_eur_cents: line.netEurCents,
          save_as_product: line.saveAsProduct,
        })),
      ),
    ],
  );
}

// The sums by VAT treatment of a draft are written whole, as its lines, in the currency of the document and in euro.
export async function replaceVatTotals(
  tx: CompanyTx,
  documentId: string,
  totals: readonly (DocumentVatTotalRow & { readonly id: string })[],
  at: Date,
): Promise<void> {
  await tx.query('delete from app.document_vat_totals where company_id = $1 and document_id = $2', [tx.companyId, documentId]);
  if (totals.length === 0) return;
  await tx.query(
    `insert into app.document_vat_totals
       (id, created_at, created_by, company_id, document_id, vat_treatment_id, rate_bp, net_cents, vat_cents,
        net_eur_cents, vat_eur_cents)
     select t.id, $3, $4, $1, $2, t.vat_treatment_id, t.rate_bp, t.net_cents, t.vat_cents, t.net_eur_cents, t.vat_eur_cents
       from jsonb_to_recordset($5::jsonb) as t(
              id uuid, vat_treatment_id uuid, rate_bp integer, net_cents bigint, vat_cents bigint, net_eur_cents bigint,
              vat_eur_cents bigint)`,
    [
      tx.companyId,
      documentId,
      at,
      tx.userId,
      JSON.stringify(
        totals.map((total) => ({
          id: total.id,
          vat_treatment_id: total.vatTreatmentId,
          rate_bp: total.rateBp,
          net_cents: total.netCents,
          vat_cents: total.vatCents,
          net_eur_cents: total.netEurCents,
          vat_eur_cents: total.vatEurCents,
        })),
      ),
    ],
  );
}

// „Изтрий“: the draft `id` goes with its lines and its sums; false when the company has no such draft. Its number is
// free again: a gap of the sequence when larger numbers are taken (ADR-0001). An issued document is never deleted (the
// condition, and the trigger of the migration whoever asks).
export async function deleteDraft(tx: CompanyTx, id: string): Promise<boolean> {
  const drafts = await tx.query<{ id: string }>(
    `select d.id::text as id from app.documents d where ${OURS} and d.id = $2 and d.status = '${DRAFT}' for update of d`,
    [tx.companyId, id],
  );
  if (drafts.length === 0) return false;
  await tx.query('delete from app.document_lines where company_id = $1 and document_id = $2', [tx.companyId, id]);
  await tx.query('delete from app.document_vat_totals where company_id = $1 and document_id = $2', [tx.companyId, id]);
  await tx.query(`delete from app.documents d where ${OURS} and d.id = $2 and d.status = '${DRAFT}'`, [tx.companyId, id]);
  return true;
}

// What „Издай“ writes on a draft, which keeps its number: after it the triggers of the initial migration keep the document.
export interface IssuedFields {
  readonly id: string;
  readonly version: number;
  // Null for a proforma: it has no month of the VAT and none of the accounting.
  readonly vatPeriod: string | null;
  readonly accountingPeriod: string | null;
  readonly counterpartySnapshot: unknown;
  readonly issuerSnapshot: unknown;
  readonly at: Date;
}

// False when the document is not a draft at `version` any more.
export async function markIssued(tx: CompanyTx, issued: IssuedFields): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents d
        set status = '${ISSUED}', vat_period = $4, accounting_period = $5,
            counterparty_snapshot = $6::jsonb, issuer_snapshot = $7::jsonb, issued_at = $8, issued_by = $9,
            updated_at = $8, version = d.version + 1
      where ${OURS} and d.id = $2 and d.version = $3 and d.status = '${DRAFT}'
      returning d.id::text as id`,
    [
      tx.companyId, issued.id, issued.version, issued.vatPeriod, issued.accountingPeriod,
      JSON.stringify(issued.counterpartySnapshot), JSON.stringify(issued.issuerSnapshot), issued.at, tx.userId,
    ],
  );
  return rows.length === 1;
}

// The PDF of an issued document, once: false when it has one already or is not issued.
export async function setPdfFile(tx: SystemCompanyTx, documentId: string, fileId: string, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents d set pdf_file_id = $3, updated_at = $4, version = d.version + 1
      where ${OURS} and d.id = $2 and d.issued_at is not null and d.pdf_file_id is null
      returning d.id::text as id`,
    [tx.companyId, documentId, fileId, at],
  );
  return rows.length === 1;
}

// „Платена“ and „Неплатена“ of an issued document that is not void: the day it was paid, or none. False when the
// company has no such document.
export async function setPaidOn(tx: CompanyTx, id: string, paidOn: string | null, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents d set paid_on = $3, updated_at = $4, version = d.version + 1
      where ${OURS} and d.id = $2 and d.issued_at is not null and d.status <> 'void'
      returning d.id::text as id`,
    [tx.companyId, id, paidOn, at],
  );
  return rows.length === 1;
}

// „Анулирай“ of an issued document: void from now on, with the reason, when and by whom. False when the company has no
// such issued document that is not void yet. Its number stays taken. The archive copy of its PDF is let go: the job
// invoicing.pdf keeps the one of the void document in its place.
export async function markVoid(tx: CompanyTx, id: string, reason: string, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.documents d
        set status = 'void', void_reason = $3, voided_at = $4, voided_by = $5, pdf_file_id = null, updated_at = $4, version = d.version + 1
      where ${OURS} and d.id = $2 and d.issued_at is not null and d.status <> 'void'
      returning d.id::text as id`,
    [tx.companyId, id, reason, at, tx.userId],
  );
  return rows.length === 1;
}

// A document another one is tied to, as the panel names it.
export interface LinkedDocumentRow {
  readonly id: string;
  readonly kind: DocumentKind;
  // Of the database: draft, ready, posted, exported or void.
  readonly status: string;
  readonly number: string;
  readonly issueDate: string;
  readonly dueDate: string | null;
  readonly paidOn: string | null;
  // The rate its sums in euro were made with, as IssuedDocumentRow has it: a note takes the one of its invoice.
  readonly fxRate: string | null;
  readonly fxRateDate: string | null;
  readonly fxRateSource: FxRateSource | null;
  // The date of its tax event: the VAT of a note to it is the one in force then.
  readonly taxEventDate: string;
  // Its sums, in its currency: what the credit notes to an invoice may take and what the invoices by a proforma carry.
  readonly currency: Currency;
  readonly grossCents: number;
  readonly byTreatment: readonly { readonly vatTreatmentId: string; readonly netCents: number }[];
}

const LINK_COLUMNS = `d.id::text as id, d.kind, d.status, d.number, d.issue_date::text as "issueDate",
    d.due_date::text as "dueDate", d.paid_on::text as "paidOn",
    d.fx_rate::text as "fxRate", d.fx_rate_date::text as "fxRateDate", d.fx_rate_source as "fxRateSource",
    d.tax_event_date::text as "taxEventDate", d.currency, coalesce(d.gross_cents, 0)::float8 as "grossCents",
    coalesce((select json_agg(json_build_object('vatTreatmentId', t.vat_treatment_id::text, 'netCents', coalesce(t.net_cents, 0)::float8))
                from app.document_vat_totals t where t.company_id = d.company_id and t.document_id = d.id), '[]'::json) as "byTreatment"`;

// The documents `ids` of the company.
export async function findLinkedDocuments(tx: ReadTx, ids: readonly string[]): Promise<LinkedDocumentRow[]> {
  if (ids.length === 0) return [];
  return tx.query<LinkedDocumentRow>(`select ${LINK_COLUMNS} from app.documents d where ${OURS} and d.id = any($2::uuid[])`, [tx.companyId, ids]);
}

// How a document points to another: it is a note to it, an invoice by it, or made in its place.
export type DocumentRelation = 'corrects' | 'basedOn' | 'replaces';

// The documents that point to the document `id`, the oldest first, each with how.
export async function findDocumentsPointingTo(tx: ReadTx, id: string): Promise<(LinkedDocumentRow & { readonly relation: DocumentRelation })[]> {
  return tx.query<LinkedDocumentRow & { readonly relation: DocumentRelation }>(
    `select ${LINK_COLUMNS},
            case when d.corrects_document_id = $2 then 'corrects' when d.based_on_document_id = $2 then 'basedOn' else 'replaces' end as relation
       from app.documents d
      where ${OURS} and (d.corrects_document_id = $2 or d.based_on_document_id = $2 or d.replaces_document_id = $2)
      order by d.id`,
    [tx.companyId, id],
  );
}

// The void invoice that fills a gap of the sequence (ADR-0001): its number and its reason, no counterparty, no lines
// and no sums. It was never issued, so it has no archive copy of a PDF and no snapshot of a counterparty; it keeps the
// snapshot of its issuer, the company as it is at „Анулирай номера“.
export interface VoidedNumberFields {
  readonly id: string;
  readonly kind: DocumentKind;
  readonly docTypeCode: string | null;
  readonly number: string;
  readonly issueDate: string;
  readonly voidReason: string;
  readonly issuerSnapshot: unknown;
  readonly at: Date;
}

export async function insertVoidedNumber(tx: CompanyTx, document: VoidedNumberFields): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, doc_type_code, status, source,
        totals_source, issue_date, tax_event_date, net_cents, vat_cents, gross_cents, net_eur_cents, vat_eur_cents,
        gross_eur_cents, number, void_reason, voided_at, voided_by, issuer_snapshot)
     values ($1, $2, $3, $2, $4, 'sale', $5, $6, 'void', 'issued', 'lines', $7, $7, 0, 0, 0, 0, 0, 0, $8, $9, $2, $3,
             $10::jsonb)`,
    [document.id, document.at, tx.userId, tx.companyId, document.kind, document.docTypeCode, document.issueDate, document.number, document.voidReason, JSON.stringify(document.issuerSnapshot)],
  );
}

// What the register of the sales documents is asked for: the kinds (null for all), one state (null for all;
// „Неплатени“ are the issued ones without a day of payment) and a text in small letters that is in the number or in
// the name of the counterparty (empty for all).
export interface SalesDocumentsFilter {
  readonly kinds: readonly DocumentKind[] | null;
  readonly state: 'unpaid' | 'draft' | 'voided' | null;
  readonly q: string;
}

export interface SalesDocumentListRow {
  readonly id: string;
  readonly kind: DocumentKind;
  // Of the database: draft, ready, posted, exported or void.
  readonly status: string;
  readonly number: string;
  readonly issueDate: string;
  readonly dueDate: string | null;
  readonly paidOn: string | null;
  readonly counterpartyName: string | null;
  readonly currency: string;
  readonly grossCents: number;
  // The next number above it that a document of the sequence of the invoices carries, the drafts too; null for the
  // largest one and for a proforma, which has no gaps.
  readonly numberAbove: string | null;
}

// The documents of the filter with the name of their counterparty: of the snapshot for an issued one, as it is now
// for a draft. $2 kinds, $3 state, $4 q.
const FILTERED = `select d.*, coalesce(d.counterparty_snapshot ->> 'name', c.name) as counterparty_name
    from app.documents d
    left join app.counterparties c on c.company_id = d.company_id and c.id = d.counterparty_id
   where ${OURS}
     and ($2::text[] is null or d.kind = any($2::text[]))
     and ($3::text is null
          or ($3 = 'draft' and d.status = '${DRAFT}')
          or ($3 = 'voided' and d.status = 'void')
          or ($3 = 'unpaid' and d.status not in ('${DRAFT}', 'void') and d.paid_on is null))
     and ($4 = '' or strpos(d.number, $4) > 0
          or strpos(lower(coalesce(d.counterparty_snapshot ->> 'name', c.name, '') collate app.bg), $4) > 0)`;

function filterValues(tx: CompanyTx, filter: SalesDocumentsFilter): unknown[] {
  return [tx.companyId, filter.kinds, filter.state, filter.q];
}

// A sum of the database (bigint) read as text and given as a whole number of cents (ADR-0006): one a number does not
// hold exactly is refused, never rounded.
function centsOf(text: string): number {
  const cents = Number(text);
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(cents)) throw new Error(`Not a whole number of cents a number holds: "${text}"`);
  return cents;
}

// Where a page of the register starts: after the document with this date of issue, number and id, the last one of the
// page before. The place is the values themselves, not the row: a document deleted or changed meanwhile moves nothing.
export interface SalesDocumentsPosition {
  readonly issueDate: string;
  readonly number: string;
  readonly id: string;
}

// One page of the register, after the place `after`: from the newest date of issue down, in a day from the largest
// number down. An id is a UUID v7, so it grows with the time.
export async function listSalesDocuments(
  tx: CompanyTx,
  filter: SalesDocumentsFilter,
  page: { readonly after: SalesDocumentsPosition | null; readonly limit: number },
): Promise<SalesDocumentListRow[]> {
  const rows = await tx.query<Omit<SalesDocumentListRow, 'grossCents'> & { readonly grossCents: string }>(
    `with filtered as (${FILTERED})
     select f.id::text as id, f.kind, f.status, f.number, f.issue_date::text as "issueDate", f.due_date::text as "dueDate",
            f.paid_on::text as "paidOn", f.counterparty_name as "counterpartyName", f.currency,
            f.gross_cents::text as "grossCents",
            case when f.kind <> 'proforma' then
              (select min(n.number) from app.documents n
                where n.company_id = f.company_id and n.direction = 'sale' and n.source = 'issued'
                  and n.kind <> 'proforma' and n.number > f.number)
            end as "numberAbove"
       from filtered f
      where $5::date is null or (f.issue_date, f.number, f.id) < ($5::date, $6::text, $7::uuid)
      order by f.issue_date desc, f.number desc, f.id desc
      limit $8`,
    [...filterValues(tx, filter), page.after?.issueDate ?? null, page.after?.number ?? null, page.after?.id ?? null, page.limit],
  );
  return rows.map((row) => ({ ...row, grossCents: centsOf(row.grossCents) }));
}

// The sum in euro of the documents of the filter of one month, one kind and one status.
export interface SalesMonthSumRow {
  readonly month: string;
  readonly kind: DocumentKind;
  readonly status: string;
  readonly grossEurCents: number;
}

// The sums of the whole filter in the months `months` ('YYYY-MM'), not of the rows of a page.
export async function sumSalesDocumentsByMonth(tx: CompanyTx, filter: SalesDocumentsFilter, months: readonly string[]): Promise<SalesMonthSumRow[]> {
  if (months.length === 0) return [];
  const rows = await tx.query<Omit<SalesMonthSumRow, 'grossEurCents'> & { readonly grossEurCents: string }>(
    `with filtered as (${FILTERED})
     select to_char(f.issue_date, 'YYYY-MM') as month, f.kind, f.status, sum(f.gross_eur_cents)::text as "grossEurCents"
       from filtered f
      where to_char(f.issue_date, 'YYYY-MM') = any($5::text[])
      group by 1, 2, 3`,
    [...filterValues(tx, filter), months],
  );
  return rows.map((row) => ({ ...row, grossEurCents: centsOf(row.grossEurCents) }));
}

// The sum in euro of the unpaid documents of one counterparty, one kind and one status.
export interface UnpaidSumRow {
  readonly counterpartyId: string;
  readonly kind: DocumentKind;
  readonly status: string;
  readonly grossEurCents: number;
}

// The sums of the documents the company issues that have no day of payment, by counterparty, kind and status: what
// „дължи“ is read from. The drafts and the void documents are left out here already, so a company with many of them
// does not read them; which of the rest are owed is the rule's.
export async function sumUnpaidByCounterparty(tx: CompanyTx): Promise<UnpaidSumRow[]> {
  const rows = await tx.query<Omit<UnpaidSumRow, 'grossEurCents'> & { readonly grossEurCents: string }>(
    `select d.counterparty_id::text as "counterpartyId", d.kind, d.status, sum(d.gross_eur_cents)::text as "grossEurCents"
       from app.documents d
      where ${OURS} and d.counterparty_id is not null and d.paid_on is null and d.status not in ('${DRAFT}', 'void')
      group by 1, 2, 3`,
    [tx.companyId],
  );
  return rows.map((row) => ({ ...row, grossEurCents: centsOf(row.grossEurCents) }));
}

// How many documents the company issues, the drafts and the void ones too, whatever the filter.
export async function countSalesDocuments(tx: CompanyTx): Promise<number> {
  const rows = await tx.query<{ count: number }>(`select count(*)::int as count from app.documents d where ${OURS}`, [tx.companyId]);
  return rows[0]?.count ?? 0;
}

// A number of a sequence with the date of issue of its document, and whether the document was issued: a draft was
// not, and neither was a void number that fills a gap, which carries the day it was made void.
export interface SequenceNumberRow {
  readonly number: string;
  readonly issueDate: string | null;
  readonly issued: boolean;
}

// Which numbers of a sequence are read: the sequence is the documents of `kinds` the company issues; without the
// document `exceptId` (the draft that asks); only the ones that were issued with `issuedOnly`, else the drafts and the
// void numbers that fill a gap too; `around` is
// the number the question is about, null when it is only about the next number.
export interface SequenceNumbersQuery {
  readonly kinds: readonly DocumentKind[];
  readonly exceptId: string | null;
  readonly issuedOnly: boolean;
  readonly around: string | null;
}

// The numbers of a sequence a rule of the numbering looks at (ADR-0001), not all of them: the smallest and the largest
// one, and for `around` the document that carries it and the nearest number under it and above it. A number is 10
// digits, so the order of the text is the order of the numbers.
export async function findSequenceNumbers(tx: CompanyTx, query: SequenceNumbersQuery): Promise<SequenceNumberRow[]> {
  return tx.query<SequenceNumberRow>(
    `with n as (
       select d.number, d.issue_date::text as "issueDate", d.issued_at is not null as issued
         from app.documents d
        where ${OURS} and d.kind = any($2::text[]) and ($3::uuid is null or d.id <> $3::uuid)
          and (not $4::boolean or d.issued_at is not null)
     )
     (select * from n order by number limit 1)
     union (select * from n order by number desc limit 1)
     union (select * from n where number = $5)
     union (select * from n where number < $5 order by number desc limit 1)
     union (select * from n where number > $5 order by number limit 1)
     order by number`,
    [tx.companyId, query.kinds, query.exceptId, query.issuedOnly, query.around],
  );
}
