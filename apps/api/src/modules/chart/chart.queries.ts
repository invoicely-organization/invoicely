import { salesTreatmentCodes } from '@invoicely/domain/vat';
import type { DocumentKind, ViesKind } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The read-only queries of module chart for other modules (ADR-011): ready objects, not rows of its tables. The
// reference table vat_treatments is the same for every company and read by every role (ADR-006 §2; migration 0003).

// One version of a VAT treatment (ADR-003 §4): a line of a document keeps its id (ADR-006 §3). `cells` is the cell of
// the base and of the tax in the VAT return; both missing: the line writes nothing there.
export interface VatTreatmentVersion {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly legalBasis: string | null;
  readonly rateBp: number | null;
  readonly credit: 'full' | 'none' | 'partial';
  readonly cells: { readonly base?: number; readonly vat?: number };
  readonly requiresProtocol117: boolean;
  readonly requiresVatNumber: boolean;
  readonly viesKind: ViesKind | null;
}

const VAT_TREATMENT_COLUMNS = `id::text as id, code, title, legal_basis as "legalBasis", rate_bp as "rateBp", credit, cells,
  requires_protocol_117 as "requiresProtocol117", requires_vat_number as "requiresVatNumber", vies_kind as "viesKind"`;

// The version with this id, in force or not: a document keeps the version it was made with (ADR-006 §3). Null when
// there is no such version.
export async function getVatTreatment(tx: CompanyTx | SystemCompanyTx, id: string): Promise<VatTreatmentVersion | null> {
  const rows = await tx.query<VatTreatmentVersion>(`select ${VAT_TREATMENT_COLUMNS} from app.vat_treatments where id = $1`, [id]);
  return rows[0] ?? null;
}

export interface SalesTreatmentsFilter {
  readonly documentKind: DocumentKind;
  // The date of the tax event of the document, else its date of issue ('YYYY-MM-DD'; ADR-006 §3).
  readonly date: string;
  // Whether the company is registered for VAT on that date (isVatRegisteredOn of packages/domain).
  readonly vatRegistered: boolean;
}

// The treatments a sale document of this kind may carry (salesTreatmentCodes of packages/domain), each in the version
// in force on the date and not corrected (ADR-006 §2), in the order of the rule.
export async function listSalesTreatments(tx: CompanyTx | SystemCompanyTx, filter: SalesTreatmentsFilter): Promise<VatTreatmentVersion[]> {
  const codes = salesTreatmentCodes(filter.documentKind, filter.vatRegistered);
  if (codes.length === 0) return [];
  return tx.query<VatTreatmentVersion>(
    `select ${VAT_TREATMENT_COLUMNS}
       from app.vat_treatments
      where code = any($1::text[]) and superseded_by_id is null
        and valid_from <= $2::date and (valid_to is null or valid_to >= $2::date)
      order by array_position($1::text[], code)`,
    [codes, filter.date],
  );
}
