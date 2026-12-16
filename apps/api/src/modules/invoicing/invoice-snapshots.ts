import { z } from 'zod';
import type { SheetDocument, SheetLine, SheetLink } from '@invoicely/domain/sheet';
import {
  type Currency,
  type DocumentKind,
  type InvoiceIssuer,
  type InvoiceParty,
  type InvoiceVatRow,
  type PaymentMethod,
  type SalesDocumentEuro,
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
