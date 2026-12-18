import { eurCentsOf, lineNetCents, sumCents, vatCentsOf } from '../money/index.ts';

// A calendar date as text, 'YYYY-MM-DD', and a month as text, 'YYYY-MM'.
type LocalDate = string;
type YearMonth = string;

// The days from `from` to `to`: 0 the same day, 1 the next, -14 fourteen days before. Date.UTC counts in UTC, so the
// time zone of the process changes nothing.
function daysBetween(from: LocalDate, to: LocalDate): number {
  const utc = (date: LocalDate): number => {
    const [year, month, day] = date.split('-').map(Number);
    return Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

// The rules of an issued invoice that need no database: its sums, the term of чл. 113, ал. 4 ЗДДС, its VAT
// month and the data of the recipient it carries.

export interface InvoiceLineInput {
  // Decimals as text, up to 4 digits after the point.
  readonly quantity: string;
  readonly unitPrice: string;
  readonly vatTreatmentId: string;
  // The rate of the treatment of the line in basis points; null for a supply without a rate on the document.
  readonly rateBp: number | null;
}

// The value of a line without VAT. A line has no VAT of its own: the VAT is of the treatment (ADR-0006).
export interface LineSums {
  readonly netCents: number;
}

// The base and the VAT of one treatment of a document.
export interface TreatmentSums {
  readonly vatTreatmentId: string;
  readonly rateBp: number | null;
  readonly netCents: number;
  readonly vatCents: number;
}

export interface InvoiceTotals {
  readonly lines: readonly LineSums[];
  // One row per VAT treatment, in the order the treatments first appear on the lines.
  readonly byTreatment: readonly TreatmentSums[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
}

// The sums of a sales document (ADR-0006). The value of each line is rounded to the cent; the VAT is worked out
// once for each treatment, from the sum of the values of its lines, so it is the rate of the base exactly: three lines
// of 0,99 € at 20% are 2,97 € and 0,59 €, not three times 0,20 €. The totals are the sums of the rows by treatment.
export function invoiceTotals(lines: readonly InvoiceLineInput[]): InvoiceTotals {
  const sums = lines.map((line) => ({ netCents: lineNetCents(line.quantity, line.unitPrice) }));
  const bases = new Map<string, { rateBp: number | null; netCents: number }>();
  lines.forEach((line, index) => {
    const known = bases.get(line.vatTreatmentId);
    bases.set(line.vatTreatmentId, { rateBp: line.rateBp, netCents: sumCents([known?.netCents ?? 0, sums[index]?.netCents ?? 0]) });
  });
  const byTreatment = [...bases].map(([vatTreatmentId, { rateBp, netCents }]) => ({
    vatTreatmentId,
    rateBp,
    netCents,
    vatCents: vatCentsOf(netCents, rateBp),
  }));
  const netCents = sumCents(byTreatment.map((row) => row.netCents));
  const vatCents = sumCents(byTreatment.map((row) => row.vatCents));
  return { lines: sums, byTreatment, netCents, vatCents, grossCents: sumCents([netCents, vatCents]) };
}

// The sums in euro of a document in another currency.
export interface EuroTotals {
  // The value of each line in euro: for the lines only, the sums of the document are not made of them.
  readonly lines: readonly { readonly netEurCents: number }[];
  readonly byTreatment: readonly { readonly vatTreatmentId: string; readonly netEurCents: number; readonly vatEurCents: number }[];
  readonly netEurCents: number;
  readonly vatEurCents: number;
  readonly grossEurCents: number;
}

// The sums of a document in another currency in euro, by the rate of its currency (units of it for one euro, as the ECB
// publishes it). The base and the VAT of each treatment are turned into euro by themselves, and the totals are their
// sums (ADR-0006), so the VAT journals, which carry the rows by treatment, add up to the document.
export function invoiceEuroTotals(totals: InvoiceTotals, rate: string): EuroTotals {
  const byTreatment = totals.byTreatment.map((row) => ({
    vatTreatmentId: row.vatTreatmentId,
    netEurCents: eurCentsOf(row.netCents, rate),
    vatEurCents: eurCentsOf(row.vatCents, rate),
  }));
  const netEurCents = sumCents(byTreatment.map((row) => row.netEurCents));
  const vatEurCents = sumCents(byTreatment.map((row) => row.vatEurCents));
  return {
    lines: totals.lines.map((line) => ({ netEurCents: eurCentsOf(line.netCents, rate) })),
    byTreatment,
    netEurCents,
    vatEurCents,
    grossEurCents: sumCents([netEurCents, vatEurCents]),
  };
}

// The term for issuing an invoice, in days from the tax event (чл. 113, ал. 4 ЗДДС).
export const INVOICE_TERM_DAYS = 5;

// How many days after the tax event the invoice is issued, when that is more than the 5 days of the law; null for an
// invoice in time.
export function lateInvoiceDays(issueDate: LocalDate, taxEventDate: LocalDate): number | null {
  const days = daysBetween(taxEventDate, issueDate);
  return days > INVOICE_TERM_DAYS ? days : null;
}

// The VAT month of an issued invoice: the month of its issue; an
// invoice issued late goes to the month of its tax event.
export function invoiceVatPeriod(issueDate: LocalDate, taxEventDate: LocalDate): YearMonth {
  const date = lateInvoiceDays(issueDate, taxEventDate) === null ? issueDate : taxEventDate;
  return date.slice(0, 7);
}

// The accounting month of an issued invoice: the month of its tax event, when the income is earned.
export function invoiceAccountingPeriod(taxEventDate: LocalDate): YearMonth {
  return taxEventDate.slice(0, 7);
}

// The data of the recipient an invoice carries (ЗДДС чл. 114, ал. 1, т. 7: "име и адрес на получателя по
// доставката"), in the order a message names them.
const RECIPIENT_FIELDS = ['name', 'street', 'city'] as const;
export type RecipientInvoiceField = (typeof RECIPIENT_FIELDS)[number];
export type RecipientInvoiceData = Readonly<Record<RecipientInvoiceField, string | null>>;

// The fields of the recipient that are missing or blank.
export function missingRecipientInvoiceData(recipient: RecipientInvoiceData): RecipientInvoiceField[] {
  return RECIPIENT_FIELDS.filter((field) => (recipient[field] ?? '').trim() === '');
}

// The data of the company an invoice carries as its issuer (ЗДДС чл. 114, ал. 1, т. 4 and 5: name, address and the
// number of чл. 94, ал. 2, else the ЕИК of чл. 84 ДОПК), in the order a message names them. The VAT number is asked
// only of a company registered for VAT.
const ISSUER_FIELDS = ['name', 'eik', 'street', 'city', 'postalCode', 'country', 'vatNumber'] as const;
export type IssuerInvoiceField = (typeof ISSUER_FIELDS)[number];
export type IssuerInvoiceData = Readonly<Record<IssuerInvoiceField, string | null>> & {
  // "ДДС регистрация от", 'YYYY-MM-DD'; null when the company is not registered for VAT.
  readonly vatRegisteredFrom: string | null;
};

function isBlank(value: string | null): boolean {
  return (value ?? '').trim() === '';
}

// Whether the company has a VAT number and no date of its registration. The act of registration gives both, and the
// register keeps both (ЗДДС чл. 94, ал. 2): the number alone does not say from when the company charges VAT, so the
// date is asked, never assumed.
export function vatNumberWithoutRegistrationDate(issuer: Pick<IssuerInvoiceData, 'vatNumber' | 'vatRegisteredFrom'>): boolean {
  return !isBlank(issuer.vatNumber) && isBlank(issuer.vatRegisteredFrom);
}

// The fields of the issuer that are missing or blank.
export function missingIssuerInvoiceData(issuer: IssuerInvoiceData): IssuerInvoiceField[] {
  return ISSUER_FIELDS.filter((field) =>
    field === 'vatNumber' ? !isBlank(issuer.vatRegisteredFrom) && isBlank(issuer.vatNumber) : isBlank(issuer[field]),
  );
}
