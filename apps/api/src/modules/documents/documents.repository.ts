import {
  type CounterpartyType,
  type DocumentKind,
  type NewProduct,
  PRODUCT_CODE_MAX_LENGTH,
  type Product,
  type VatCategory,
  type ViesKind,
} from '@invoicely/shared';
import type { DocumentKindDirection, VatCredit } from '@invoicely/db/documents';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';
import { inForceOn } from '../../common/reference/index.js';

// The queries of module documents on its table products, private to the module. RLS shows
// the rows of the company of the transaction only, and only to a user with an access to it; every query also names the
// company.

// A product as the contract gives it. The price is numeric(18,4) and leaves the database as text without the
// zeros at the end ("100.0000" is "100"): it is never a float.
const COLUMNS = `p.id::text as id, p.code, p.name, p.kind, p.unit_code as "unitCode", p.cn8_code as "cn8Code",
    trim_scale(p.default_unit_price)::text as "defaultUnitPrice",
    p.price_currency as "priceCurrency", p.is_active as "isActive", p.version`;

// The order of the list: the codes that are numbers first, by size ("2" before "10"), then the other codes
// by the alphabet of ICU for Bulgarian (the collation app.bg of the initial migration). Two codes of one number ("1", "01")
// are told apart by the code itself; a code is once in a company, so the order is total.
const KEYED = `select p.*, p.code !~ '^[0-9]+$' as is_text,
         case when p.code ~ '^[0-9]+$' then p.code::numeric else 0 end as code_number
    from app.products p where p.company_id = $1`;
const ORDER = 'p.is_text, p.code_number, p.code collate app.bg';

// Every change of the products of one company waits here for the one before it, until the end of its transaction: of
// two products with one code at the same time the second sees the first.
export async function lockProducts(tx: CompanyTx): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.product:' || $1, 0))", [tx.companyId]);
}

export async function findProduct(tx: CompanyTx, id: string): Promise<Product | null> {
  const rows = await tx.query<Product>(`select ${COLUMNS} from app.products p where p.company_id = $1 and p.id = $2`, [tx.companyId, id]);
  return rows[0] ?? null;
}

// The products of the company among `ids`, in the order of the list.
export async function findProductsByIds(tx: CompanyTx, ids: readonly string[]): Promise<Product[]> {
  return tx.query<Product>(
    `with keyed as (${KEYED})
     select ${COLUMNS} from keyed p where p.id = any($2::uuid[]) order by ${ORDER}`,
    [tx.companyId, ids],
  );
}

// One page of the list, after the product `afterId`, the last one of the page before. A term
// (`searchTermsOf`) matches when the code, the name or the name in small Latin letters (app.latin_lower of the
// initial migration) contains it, as `productMatches`; `activeOnly` leaves out the stopped products.
export async function listProducts(
  tx: CompanyTx,
  page: { terms: readonly string[]; activeOnly: boolean; afterId: string | null; limit: number },
): Promise<Product[]> {
  return tx.query<Product>(
    `with keyed as (${KEYED})
     select ${COLUMNS} from keyed p
      where (cardinality($2::text[]) = 0 or exists (
              select 1 from unnest($2::text[]) as t(term)
               where strpos(lower(p.code collate app.bg), t.term) > 0
                  or strpos(lower(p.name collate app.bg), t.term) > 0
                  or strpos(app.latin_lower(p.name), t.term) > 0))
        and (not $3::boolean or p.is_active)
        and ($4::uuid is null or exists (
              select 1 from keyed l
               where l.id = $4::uuid
                 and (p.is_text, p.code_number, p.code collate app.bg) > (l.is_text, l.code_number, l.code collate app.bg)))
      order by ${ORDER}
      limit $5`,
    [tx.companyId, page.terms, page.activeOnly, page.afterId, page.limit],
  );
}

// The product of the company with this name, whatever the case of its letters, stopped or not; the first one by the
// time it was made when there are several. Null when the company has none.
export async function findProductByName(tx: CompanyTx, name: string): Promise<Product | null> {
  const rows = await tx.query<Product>(
    `select ${COLUMNS} from app.products p
      where p.company_id = $1 and lower(p.name collate app.bg) = lower($2 collate app.bg)
      order by p.id limit 1`,
    [tx.companyId, name],
  );
  return rows[0] ?? null;
}

// Whether a product of the company, other than `exceptId`, has the code.
export async function codeTaken(tx: CompanyTx, code: string, exceptId: string | null): Promise<boolean> {
  const rows = await tx.query<{ taken: boolean }>(
    `select exists (select 1 from app.products
                     where company_id = $1 and code = $2 and ($3::uuid is null or id <> $3::uuid)) as taken`,
    [tx.companyId, code, exceptId],
  );
  return rows[0]?.taken === true;
}

// The next number after the largest number among the codes of the company; "1" when no code is a number.
// The sum is made by Postgres on numeric, not on a float. A code of 35 digits does not count: the number after it
// could take 36, more than a code may have (PRODUCT_CODE_MAX_LENGTH).
export async function nextProductCode(tx: CompanyTx): Promise<string> {
  const rows = await tx.query<{ code: string }>(
    `select (coalesce(max(code::numeric), 0) + 1)::text as code from app.products
      where company_id = $1 and code ~ '^[0-9]+$' and length(code) < $2`,
    [tx.companyId, PRODUCT_CODE_MAX_LENGTH],
  );
  return rows[0]?.code ?? '1';
}

function values(p: NewProduct): unknown[] {
  return [p.code, p.name, p.kind, p.unitCode, p.cn8Code, p.defaultUnitPrice, p.isActive, p.priceCurrency];
}

export async function insertProduct(tx: CompanyTx, row: { id: string; at: Date; product: NewProduct }): Promise<void> {
  await tx.query(
    `insert into app.products (id, created_at, created_by, updated_at, company_id, code, name, kind, unit_code, cn8_code,
       default_unit_price, is_active, price_currency)
     values ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10::numeric, $11, $12)`,
    [row.id, row.at, tx.userId, tx.companyId, ...values(row.product)],
  );
}

// Sets every field when the version is still `version` and raises it by 1; false when it is another one.
export async function updateProduct(
  tx: CompanyTx,
  change: { id: string; version: number; at: Date; product: NewProduct },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.products
        set code = $4, name = $5, kind = $6, unit_code = $7, cn8_code = $8, default_unit_price = $9::numeric,
            is_active = $10, price_currency = $11, version = version + 1, updated_at = $3
      where company_id = $1 and id = $2 and version = $12
      returning id::text as id`,
    [tx.companyId, change.id, change.at, ...values(change.product), change.version],
  );
  return rows.length === 1;
}

// One version of a kind of document: a row of the reference table document_kinds, the same for
// every company. `direction`: the sales, the expenses or both; `napDocTypeCode`: the code of the column „Вид на
// документа“ of the VAT journals.
export interface DocumentKindVersion {
  readonly id: string;
  readonly code: DocumentKind;
  readonly title: string;
  readonly direction: DocumentKindDirection;
  readonly napDocTypeCode: string | null;
}

// The version of the kind in force on `date` ('YYYY-MM-DD').
export async function findDocumentKind(tx: CompanyTx | SystemCompanyTx, code: DocumentKind, date: string): Promise<DocumentKindVersion | null> {
  const rows = await tx.query<DocumentKindVersion>(
    `select id::text as id, code, title, direction, nap_doc_type_code as "napDocTypeCode"
       from app.document_kinds
      where code = $1 and ${inForceOn('$2')}`,
    [code, date],
  );
  return rows[0] ?? null;
}

// One version of a VAT treatment: a row of the reference table vat_treatments, the same for every
// company: a line of a document keeps its id. `cells` is the cell of the base and of the tax in the VAT
// return; both missing: the line writes nothing there. `vatCategory` and `exemptionReasonCode` are what an e-invoice
// carries for it (EN 16931: BT-151 and BT-121); `counterpartyTypes` the kinds of counterparty a line may carry it for.
export interface VatTreatmentVersion {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly legalBasis: string | null;
  readonly rateBp: number | null;
  readonly credit: VatCredit;
  readonly cells: { readonly base?: number; readonly vat?: number };
  readonly requiresProtocol117: boolean;
  readonly requiresVatNumber: boolean;
  readonly viesKind: ViesKind | null;
  readonly vatCategory: VatCategory | null;
  readonly exemptionReasonCode: string | null;
  readonly counterpartyTypes: readonly CounterpartyType[];
}

const VAT_TREATMENT_COLUMNS = `id::text as id, code, title, legal_basis as "legalBasis", rate_bp as "rateBp", credit, cells,
  requires_protocol_117 as "requiresProtocol117", requires_vat_number as "requiresVatNumber", vies_kind as "viesKind",
  en16931_category as "vatCategory", exemption_reason_code as "exemptionReasonCode", counterparty_types as "counterpartyTypes"`;

// The version with this id, in force or not: a document keeps the version it was made with.
export async function findVatTreatment(tx: CompanyTx | SystemCompanyTx, id: string): Promise<VatTreatmentVersion | null> {
  const rows = await tx.query<VatTreatmentVersion>(`select ${VAT_TREATMENT_COLUMNS} from app.vat_treatments where id = $1`, [id]);
  return rows[0] ?? null;
}

// The versions `ids` with their days, as a line that carries one is checked against the date of its document.
export async function findVatTreatmentDays(
  tx: CompanyTx | SystemCompanyTx,
  ids: readonly string[],
): Promise<{ readonly id: string; readonly code: string; readonly title: string; readonly validFrom: string; readonly validTo: string | null }[]> {
  if (ids.length === 0) return [];
  return tx.query(
    `select id::text as id, code, title, valid_from::text as "validFrom", valid_to::text as "validTo" from app.vat_treatments where id = any($1::uuid[])`,
    [ids],
  );
}

// Every version of the treatments of `codes` that is not corrected by another, with its days, in the order of `codes`
// and then of the days.
export async function findVatTreatmentVersions(
  tx: CompanyTx | SystemCompanyTx,
  codes: readonly string[],
): Promise<(VatTreatmentVersion & { readonly validFrom: string; readonly validTo: string | null })[]> {
  if (codes.length === 0) return [];
  return tx.query<VatTreatmentVersion & { readonly validFrom: string; readonly validTo: string | null }>(
    `select ${VAT_TREATMENT_COLUMNS}, valid_from::text as "validFrom", valid_to::text as "validTo"
       from app.vat_treatments
      where code = any($1::text[]) and superseded_by_id is null
      order by array_position($1::text[], code), valid_from`,
    [codes],
  );
}

// The treatments of `codes`, each in the version in force on `date`, in the order of `codes`.
export async function findVatTreatmentsInForce(
  tx: CompanyTx | SystemCompanyTx,
  codes: readonly string[],
  date: string,
): Promise<VatTreatmentVersion[]> {
  if (codes.length === 0) return [];
  return tx.query<VatTreatmentVersion>(
    `select ${VAT_TREATMENT_COLUMNS}
       from app.vat_treatments
      where code = any($1::text[]) and ${inForceOn('$2')}
      order by array_position($1::text[], code)`,
    [codes, date],
  );
}
