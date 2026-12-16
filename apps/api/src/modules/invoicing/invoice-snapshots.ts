import { z } from 'zod';
import { type Currency, type InvoiceIssuer, type InvoiceParty, type InvoiceVatRow, type PaymentMethod, type SalesDocumentEuro, invoiceAddressOf } from '@invoicely/shared';
import type { InvoicePdfData, InvoicePdfLine } from './invoice-pdf.js';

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

// What of an issued document its PDF prints.
export interface IssuedDocumentRecord {
  readonly number: string;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly paymentMethod: PaymentMethod;
  readonly orderReference: string | null;
  readonly issuedAt: Date;
  readonly issuedByName: string | null;
  readonly issuerSnapshot: unknown;
  readonly counterpartySnapshot: unknown;
  readonly lines: readonly InvoicePdfLine[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  readonly currency: Currency;
  // The sums in euro the document keeps, with its rate; null for a document in euro.
  readonly euro: SalesDocumentEuro | null;
  readonly note: string | null;
}

// The data of the PDF of an issued invoice: its two sides as the snapshots kept them at „Издай“, never as
// the company or the counterparty are now, so every download of the invoice prints the same; the VAT rows come ready.
export function invoicePdfDataOf(document: IssuedDocumentRecord, vatBreakdown: readonly InvoiceVatRow[]): InvoicePdfData {
  return {
    number: document.number,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    paymentMethod: document.paymentMethod,
    orderReference: document.orderReference,
    issuedAt: document.issuedAt,
    issuedByName: document.issuedByName,
    issuer: issuerOf(issuerSnapshotSchema.parse(document.issuerSnapshot)),
    recipient: partyOf(partySnapshotSchema.parse(document.counterpartySnapshot)),
    lines: document.lines,
    vatBreakdown,
    netCents: document.netCents,
    vatCents: document.vatCents,
    grossCents: document.grossCents,
    currency: document.currency,
    euro: document.euro,
    note: document.note,
  };
}
