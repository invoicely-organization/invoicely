import type { DocumentKind, UnitCode } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The queries of module documents on its tables documents and document_lines for the documents the company issues,
// private to the module. RLS shows the rows of the company of the transaction
// only; every query also names the company. Every document here is outgoing and made on the platform
// (`direction` outgoing, `source` issued), in euro, so its sums in euro are its sums.

// A document is read by a user of the company, or by a job of the system for it (the PDF).
type ReadTx = CompanyTx | SystemCompanyTx;

// The status of a document that is issued and not posted yet (an outgoing document goes draft → ready).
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
  readonly bankAccountId: string | null;
  readonly note: string | null;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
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
    d.bank_account_id::text as "bankAccountId", d.note, d.net_cents::float8 as "netCents",
    d.vat_cents::float8 as "vatCents", d.gross_cents::float8 as "grossCents", d.vat_period as "vatPeriod",
    d.issued_at as "issuedAt", d.issued_by::text as "issuedById",
    (select coalesce(nullif(u.full_name, ''), u.email) from app.users u where u.id = d.issued_by) as "issuedByName",
    d.pdf_file_id::text as "pdfFileId", d.counterparty_snapshot as "counterpartySnapshot",
    d.issuer_snapshot as "issuerSnapshot", d.version`;

const OURS = "d.company_id = $1 and d.direction = 'outgoing' and d.source = 'issued'";

export interface IssuedDocumentLineRow {
  readonly productId: string | null;
  readonly description: string;
  readonly unitCode: UnitCode;
  // numeric(18,4) as text without the zeros at the end ("10.0000" is "10"): never a float.
  readonly quantity: string;
  readonly unitPrice: string;
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
}

// The base and the VAT of a document for one VAT treatment (`document_vat_totals`): the VAT is of the treatment, not of
// a line (ADR-0006).
export interface DocumentVatTotalRow {
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
  readonly vatCents: number;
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
            l.vat_treatment_id::text as "vatTreatmentId", l.rate_bp as "rateBp", l.net_cents::float8 as "netCents"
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
            t.vat_cents::float8 as "vatCents"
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
  readonly bankAccountId: string | null;
  readonly note: string | null;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
}

export async function insertDraft(tx: CompanyTx, draft: DraftFields & { readonly id: string; readonly at: Date }): Promise<void> {
  await tx.query(
    `insert into app.documents
       (id, created_at, created_by, updated_at, company_id, direction, kind, doc_type_code, status, source,
        totals_source, counterparty_id, issue_date, tax_event_date, due_date, bank_account_id, note, net_cents,
        vat_cents, gross_cents, net_eur_cents, vat_eur_cents, gross_eur_cents, number)
     values ($1, $2, $3, $2, $4, 'outgoing', $5, $6, '${DRAFT}', 'issued', 'lines', $7, $8, $9, $10, $11, $12, $13, $14,
             $15, $13, $14, $15, $16)`,
    [
      draft.id, draft.at, tx.userId, tx.companyId, draft.kind, draft.docTypeCode, draft.counterpartyId, draft.issueDate,
      draft.taxEventDate, draft.dueDate, draft.bankAccountId, draft.note, draft.netCents, draft.vatCents, draft.grossCents,
      draft.number,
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
            bank_account_id = $9, note = $10, net_cents = $11, vat_cents = $12, gross_cents = $13, net_eur_cents = $11,
            vat_eur_cents = $12, gross_eur_cents = $13, updated_at = $14, version = d.version + 1,
            number = $15
      where ${OURS} and d.id = $2 and d.version = $3 and d.status = '${DRAFT}'
      returning d.id::text as id`,
    [
      tx.companyId, draft.id, draft.version, draft.docTypeCode, draft.counterpartyId, draft.issueDate, draft.taxEventDate,
      draft.dueDate, draft.bankAccountId, draft.note, draft.netCents, draft.vatCents, draft.grossCents, draft.at,
      draft.number,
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
        unit_price, vat_treatment_id, rate_bp, net_cents, net_eur_cents)
     select l.id, $3, $4, $1, $2, l.line_no, l.description, l.product_id, l.unit_code, l.quantity, l.unit_price,
            l.vat_treatment_id, l.rate_bp, l.net_cents, l.net_cents
       from jsonb_to_recordset($5::jsonb) as l(
              id uuid, line_no integer, description text, product_id uuid, unit_code text, quantity numeric(18,4),
              unit_price numeric(18,4), vat_treatment_id uuid, rate_bp integer, net_cents bigint)`,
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
        })),
      ),
    ],
  );
}

// The sums by VAT treatment of a draft are written whole, as its lines. Every document is in euro today, so the sums in
// euro are the same.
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
     select t.id, $3, $4, $1, $2, t.vat_treatment_id, t.rate_bp, t.net_cents, t.vat_cents, t.net_cents, t.vat_cents
       from jsonb_to_recordset($5::jsonb) as t(id uuid, vat_treatment_id uuid, rate_bp integer, net_cents bigint, vat_cents bigint)`,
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
        })),
      ),
    ],
  );
}

// What „Издай“ writes on a draft, which keeps its number: after it the triggers of the initial migration keep the document.
export interface IssuedFields {
  readonly id: string;
  readonly version: number;
  readonly vatPeriod: string;
  readonly accountingPeriod: string;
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

export interface IssuedDocumentsFilter {
  readonly kind: DocumentKind;
  // 'draft', 'issued' (issued and not void) or 'void'; null for all.
  readonly status: 'draft' | 'issued' | 'void' | null;
  // In small letters; matches the number or the name of the counterparty. Empty for all.
  readonly q: string;
  readonly from: string | null;
  readonly to: string | null;
}

export interface IssuedDocumentListRow {
  readonly id: string;
  readonly status: string;
  readonly number: string;
  readonly issueDate: string;
  readonly counterpartyName: string | null;
  readonly counterpartyVatNumber: string | null;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
}

// The documents of the filter with the name of their counterparty: of the snapshot for an issued one, as it is now
// for a draft. $2 kind, $3 status, $4 q, $5 from, $6 to.
const FILTERED = `select d.*, coalesce(d.counterparty_snapshot ->> 'name', c.name) as counterparty_name,
         coalesce(d.counterparty_snapshot ->> 'vatNumber', c.vat_number) as counterparty_vat_number
    from app.documents d
    left join app.counterparties c on c.company_id = d.company_id and c.id = d.counterparty_id
   where ${OURS} and d.kind = $2
     and ($3::text is null
          or ($3 = 'draft' and d.status = '${DRAFT}')
          or ($3 = 'void' and d.status = 'void')
          or ($3 = 'issued' and d.status not in ('${DRAFT}', 'void')))
     and ($4 = '' or strpos(d.number, $4) > 0
          or strpos(lower(coalesce(d.counterparty_snapshot ->> 'name', c.name, '') collate app.bg), $4) > 0)
     and ($5::date is null or d.issue_date >= $5::date)
     and ($6::date is null or d.issue_date <= $6::date)`;

function filterValues(tx: CompanyTx, filter: IssuedDocumentsFilter): unknown[] {
  return [tx.companyId, filter.kind, filter.status, filter.q, filter.from, filter.to];
}

// One page of the list, after the document `afterId`, the last one of the page before: the drafts first, then the
// issued ones, each by number, the largest first. An id is a UUID v7, so it grows with the time.
export async function listIssuedDocuments(
  tx: CompanyTx,
  filter: IssuedDocumentsFilter,
  page: { readonly afterId: string | null; readonly limit: number },
): Promise<IssuedDocumentListRow[]> {
  return tx.query<IssuedDocumentListRow>(
    `with filtered as (${FILTERED}),
          keyed as (select f.*, (f.status <> '${DRAFT}') as is_issued, f.number as number_key from filtered f)
     select k.id::text as id, k.status, k.number, k.issue_date::text as "issueDate",
            k.counterparty_name as "counterpartyName", k.counterparty_vat_number as "counterpartyVatNumber",
            k.net_cents::float8 as "netCents", k.vat_cents::float8 as "vatCents", k.gross_cents::float8 as "grossCents"
       from keyed k
      where $7::uuid is null or exists (
              select 1 from keyed l
               where l.id = $7::uuid
                 and (k.is_issued, l.number_key, l.id) > (l.is_issued, k.number_key, k.id))
      order by k.is_issued, k.number_key desc, k.id desc
      limit $8`,
    [...filterValues(tx, filter), page.afterId, page.limit],
  );
}

export interface IssuedDocumentsTotals {
  readonly count: number;
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
}

// The sums of the issued documents of the whole filter, without the drafts and the void ones („Общо“).
export async function totalsOfIssuedDocuments(tx: CompanyTx, filter: IssuedDocumentsFilter): Promise<IssuedDocumentsTotals> {
  const rows = await tx.query<IssuedDocumentsTotals>(
    `with filtered as (${FILTERED})
     select count(*)::int as count, coalesce(sum(f.net_cents), 0)::float8 as "netCents",
            coalesce(sum(f.vat_cents), 0)::float8 as "vatCents", coalesce(sum(f.gross_cents), 0)::float8 as "grossCents"
       from filtered f where f.status not in ('${DRAFT}', 'void')`,
    filterValues(tx, filter),
  );
  return rows[0] ?? { count: 0, netCents: 0, vatCents: 0, grossCents: 0 };
}

// A number of a sequence with the date of issue of its document.
export interface SequenceNumberRow {
  readonly number: string;
  readonly issueDate: string | null;
}

// Which numbers of a sequence are read: the sequence is the documents of `kinds` the company issues; without the
// document `exceptId` (the draft that asks); only the issued ones with `issuedOnly`, else the drafts too; `around` is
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
       select d.number, d.issue_date::text as "issueDate"
         from app.documents d
        where ${OURS} and d.kind = any($2::text[]) and ($3::uuid is null or d.id <> $3::uuid)
          and (not $4::boolean or d.status <> '${DRAFT}')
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
