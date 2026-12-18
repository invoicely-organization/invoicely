import { z } from 'zod';
import type { SheetDocument, SheetLine, SheetLink } from '@invoicely/domain/sheet';
import type { UblDocument, UblParty } from '@invoicely/domain/ubl';
import {
  type Currency,
  type DocumentKind,
  type InvoiceIssuer,
  type InvoiceParty,
  type InvoiceVatRow,
  type PaymentMethod,
  type SalesDocumentEuro,
  type UnitCode,
  type VatCategory,
  invoiceAddressOf,
} from '@invoicely/shared';

// What an issued document keeps of its two sides (`counterparty_snapshot`, `issuer_snapshot`): read back
// from the jsonb of the document with these schemas. The snapshot of a counterparty holds more (the whole
// CounterpartySnapshot of module counterparties); an invoice reads the part it prints.
export const partySnapshotSchema = z.object({
  name: z.string(),
  eik: z.string().nullable(),
  vatNumber: z.string().nullable(),
  street: z.string().nullable(),
  streetNumber: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string().nullable(),
});
export type PartySnapshot = z.infer<typeof partySnapshotSchema>;

// The company with the bank account the document is paid to; both null without an account.
export const issuerSnapshotSchema = partySnapshotSchema.extend({
  iban: z.string().nullable(),
  bankName: z.string().nullable(),
});
export type IssuerSnapshot = z.infer<typeof issuerSnapshotSchema>;

// A side of an invoice as it is printed and answered: the address of its parts in one line.
export function partyOf(snapshot: PartySnapshot): InvoiceParty {
  return {
    name: snapshot.name,
    eik: snapshot.eik,
    vatNumber: snapshot.vatNumber,
    address: invoiceAddressOf(snapshot),
    country: snapshot.country,
  };
}

export function issuerOf(snapshot: IssuerSnapshot): InvoiceIssuer {
  return { ...partyOf(snapshot), iban: snapshot.iban, bankName: snapshot.bankName };
}

// What of an issued document its sheet prints, as the database keeps it.
export interface IssuedDocumentRecord {
  readonly kind: DocumentKind;
  readonly voidReason: string | null;
  readonly number: string;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly orderReference: string | null;
  readonly issuedByName: string | null;
  readonly issuerSnapshot: unknown;
  readonly counterpartySnapshot: unknown;
  readonly lines: readonly SheetLine[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  readonly currency: Currency;
  // The sums in euro the document keeps, with its rate; null for a document in euro.
  readonly euro: SalesDocumentEuro | null;
  readonly reason: string | null;
  readonly note: string | null;
}

// What the sheet of an issued document is made of: its two sides as the snapshots kept them at „Издай“, never as the
// company or the counterparty are now, so the sheet and every download of the PDF say the same; the VAT rows and the
// documents it names come ready.
export function sheetDocumentOf(
  document: IssuedDocumentRecord,
  vatBreakdown: readonly InvoiceVatRow[],
  links: { readonly corrects: SheetLink | null; readonly basedOn: SheetLink | null },
): SheetDocument {
  return {
    kind: document.kind,
    voidReason: document.voidReason,
    number: document.number,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    paymentMethod: document.paymentMethod,
    orderReference: document.orderReference,
    issuer: issuerOf(issuerSnapshotSchema.parse(document.issuerSnapshot)),
    recipient: partyOf(partySnapshotSchema.parse(document.counterpartySnapshot)),
    lines: document.lines,
    vatBreakdown,
    totals: { netCents: document.netCents, vatCents: document.vatCents, grossCents: document.grossCents },
    currency: document.currency,
    euro: document.euro,
    reason: document.reason,
    note: document.note,
    issuedByName: document.issuedByName,
    corrects: links.corrects,
    basedOn: links.basedOn,
  };
}

// What a document reads of a VAT treatment, in the version it was made with: what is printed of it and what the UBL
// file says of it.
export interface TreatmentOfDocument {
  readonly title: string;
  readonly legalBasis: string | null;
  readonly vatCategory: VatCategory | null;
  readonly exemptionReasonCode: string | null;
}
// The treatments of a document by their ids; null for one that is not there.
export type TreatmentsOfDocument = ReadonlyMap<string, TreatmentOfDocument | null>;

// The base and the VAT a document keeps for one of its VAT treatments.
export interface VatTotalRecord {
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
  readonly vatCents: number;
}

// The ground printed for a treatment: its own, or, for a supply without VAT that has none of its own („Друго
// основание…“), the text the person wrote on the document (`freeLegalBasis`).
function groundOf(treatment: TreatmentOfDocument | null, rateBp: number | null, freeLegalBasis: string | null): string | null {
  if (treatment === null) return null;
  if (treatment.legalBasis !== null) return treatment.legalBasis;
  return rateBp === null || rateBp === 0 ? freeLegalBasis : null;
}

// The base and the VAT of each VAT treatment with its title and its ground, in the order the treatments first appear.
export function vatBreakdownOf(vatTotals: readonly VatTotalRecord[], treatments: TreatmentsOfDocument, freeLegalBasis: string | null): InvoiceVatRow[] {
  return vatTotals.map((sums) => {
    const treatment = treatments.get(sums.vatTreatmentId) ?? null;
    return {
      vatTreatmentId: sums.vatTreatmentId,
      title: treatment?.title ?? '',
      vatRateBp: sums.rateBp,
      legalBasis: groundOf(treatment, sums.rateBp, freeLegalBasis),
      netCents: sums.netCents,
      vatCents: sums.vatCents,
    };
  });
}

// What of a document its UBL file reads, as the database keeps it.
export interface UblRecord {
  readonly kind: DocumentKind;
  readonly status: UblDocument['status'];
  // The moment of „Издай“; null for a document that was never issued, which keeps no snapshots.
  readonly issuedAt: Date | null;
  readonly number: string;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly currency: Currency;
  readonly note: string | null;
  readonly reason: string | null;
  readonly orderReference: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly freeLegalBasis: string | null;
  readonly issuerSnapshot: unknown;
  readonly counterpartySnapshot: unknown;
  readonly lines: readonly {
    readonly description: string;
    readonly unitCode: UnitCode;
    readonly quantity: string;
    readonly unitPrice: string | null;
    readonly netCents: number;
    readonly vatTreatmentId: string;
    readonly rateBp: number | null;
  }[];
  readonly vatTotals: readonly VatTotalRecord[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  readonly vatEurCents: number;
}

// The sides of a document that was never issued, which keeps no snapshots: the rule of the UBL file refuses it before
// it reads them.
const NO_PARTY: UblParty = { name: '', eik: null, vatNumber: null, street: null, streetNumber: null, postalCode: null, city: null, country: null };

// What the UBL file of a document is made of: the snapshots of its two sides, its lines, the sums of each of its VAT
// treatments with the category of each, and the invoice a note is to.
export function ublDocumentOf(document: UblRecord, treatments: TreatmentsOfDocument, corrects: SheetLink | null): UblDocument {
  const issued = document.issuedAt !== null;
  const issuer = issued ? issuerSnapshotSchema.parse(document.issuerSnapshot) : null;
  const vatOf = (treatmentId: string, rateBp: number | null): UblDocument['vatTotals'][number]['vat'] => {
    const treatment = treatments.get(treatmentId) ?? null;
    return { category: treatment?.vatCategory ?? null, rateBp, legalBasis: groundOf(treatment, rateBp, document.freeLegalBasis), exemptionReasonCode: treatment?.exemptionReasonCode ?? null };
  };
  return {
    kind: document.kind,
    status: document.status,
    number: document.number,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    currency: document.currency,
    note: document.note,
    reason: document.reason,
    orderReference: document.orderReference,
    corrects: corrects === null ? null : { number: corrects.number, issueDate: corrects.issueDate },
    seller: issuer ?? NO_PARTY,
    buyer: issued ? partySnapshotSchema.parse(document.counterpartySnapshot) : NO_PARTY,
    paymentMethod: document.paymentMethod,
    iban: issuer?.iban ?? null,
    lines: document.lines.map((line) => ({
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity,
      unitPrice: line.unitPrice ?? '0',
      netCents: line.netCents,
      vat: vatOf(line.vatTreatmentId, line.rateBp),
    })),
    vatTotals: document.vatTotals.map((row) => ({ vat: vatOf(row.vatTreatmentId, row.rateBp), netCents: row.netCents, vatCents: row.vatCents })),
    netCents: document.netCents,
    vatCents: document.vatCents,
    grossCents: document.grossCents,
    vatEurCents: document.vatEurCents,
  };
}
