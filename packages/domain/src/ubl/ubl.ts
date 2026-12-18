import {
  type Currency,
  DOCUMENT_VOID_MESSAGE,
  type DocumentKind,
  EURO,
  NOT_ISSUED_MESSAGE,
  NO_UBL_FOR_MIXED_NOT_SUBJECT_MESSAGE,
  NO_UBL_FOR_PROFORMA_MESSAGE,
  NO_UBL_WITHOUT_CATEGORY_MESSAGE,
  NO_UBL_WITHOUT_COUNTRY_MESSAGE,
  type PaymentMethod,
  type UnitCode,
  type VatCategory,
} from '@invoicely/shared';
import { decimalCents, sumCents } from '../money/index.ts';
import { NO_DUE_DATE } from '../sheet/index.ts';

// The UBL file of an issued sales document: UBL 2.1 by EN 16931 (`urn:cen.eu:en16931:2017`), the semantic model of the
// European e-invoice. An invoice and a debit note are an `Invoice` (codes 380 and 383 of UNTDID 1001), a credit note a
// `CreditNote` (381); a proforma has no file. Everything in the file is what the issued document keeps: nothing is
// worked out here but the rows of the VAT by category, which the standard wants one for each category and rate.
// The names BT-… and BR-… are the terms and the rules of EN 16931.

// A side of the document as its snapshot keeps it.
export interface UblParty {
  readonly name: string;
  readonly eik: string | null;
  readonly vatNumber: string | null;
  readonly street: string | null;
  readonly streetNumber: string | null;
  readonly postalCode: string | null;
  readonly city: string | null;
  // ISO 3166-1, two letters.
  readonly country: string | null;
}

// The VAT of a line, from the treatment the line points to: the category of EN 16931 (null on a treatment from before
// the categories), the rate, and for a supply without VAT the ground with its code (VATEX), when it has one.
export interface UblVat {
  readonly category: VatCategory | null;
  readonly rateBp: number | null;
  readonly legalBasis: string | null;
  readonly exemptionReasonCode: string | null;
}

export interface UblLine {
  readonly description: string;
  readonly unitCode: UnitCode;
  // Decimals as text with a point.
  readonly quantity: string;
  readonly unitPrice: string;
  readonly netCents: number;
  readonly vat: UblVat;
}

export interface UblDocument {
  readonly kind: DocumentKind;
  readonly status: 'draft' | 'issued' | 'void';
  readonly number: string;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly currency: Currency;
  readonly note: string | null;
  // Of a note: why it is issued.
  readonly reason: string | null;
  // The number of the order of the client.
  readonly orderReference: string | null;
  // The invoice of a note.
  readonly corrects: { readonly number: string; readonly issueDate: string } | null;
  readonly seller: UblParty;
  readonly buyer: UblParty;
  readonly paymentMethod: PaymentMethod;
  // The account the document is paid to; null without one.
  readonly iban: string | null;
  readonly lines: readonly UblLine[];
  // The base and the VAT the document keeps for each of its treatments (ADR-0006), in its currency.
  readonly vatTotals: readonly { readonly vat: UblVat; readonly netCents: number; readonly vatCents: number }[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  // The VAT in euro as the document keeps it; the file carries it only for a document in another currency.
  readonly vatEurCents: number;
}

export type UblAnswer =
  | { readonly ok: true; readonly xml: string }
  | { readonly ok: false; readonly code: 'NOT_ISSUED' | 'DOCUMENT_VOID' | 'NO_UBL'; readonly message: string };

// UNTDID 1001: commercial invoice, credit note, debit note.
// Only these three kinds have a file.
const TYPE_CODE: Readonly<Partial<Record<DocumentKind, string>>> = { invoice: '380', credit_note: '381', debit_note: '383' };
// UNTDID 4461: credit transfer, in cash, bank card.
const PAYMENT_MEANS_CODE: Readonly<Record<PaymentMethod, string>> = { bank_transfer: '30', cash: '10', card: '48' };
const NOT_SUBJECT: VatCategory = 'O';
const INTRA_COMMUNITY: VatCategory = 'K';

function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// An element with a text; none for a missing or blank text. `attributes` is written as it is.
function el(name: string, text: string | null, attributes = ''): string {
  const value = (text ?? '').trim();
  return value === '' ? '' : `<cbc:${name}${attributes}>${escaped(value)}</cbc:${name}>`;
}

// An element that holds others; none when it holds nothing.
function group(name: string, ...children: readonly string[]): string {
  const inside = children.join('');
  return inside === '' ? '' : `<cac:${name}>${inside}</cac:${name}>`;
}

// 2000 is "20", 950 is "9.5".
function percent(rateBp: number): string {
  return String(rateBp / 100);
}

const TAX_SCHEME = '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>';

// The category with its rate. Outside the scope of VAT there is no rate (BR-O-05); every other category without VAT
// carries a rate of 0 (BR-AE-05, BR-IC-05, BR-G-05, BR-E-05), also where the treatment itself has none.
function categoryOf(vat: UblVat, ground = ''): string {
  const rate = vat.category === NOT_SUBJECT ? '' : el('Percent', percent(vat.rateBp ?? 0));
  return el('ID', vat.category) + rate + ground + TAX_SCHEME;
}

// One row of the VAT breakdown (BG-23): the standard has one for each category and rate, so two treatments of one
// category and rate (two exempt grounds) are one row with both grounds.
interface BreakdownRow {
  readonly vat: UblVat;
  readonly grounds: readonly string[];
  readonly codes: readonly string[];
  readonly netCents: number;
  readonly vatCents: number;
}

function breakdownOf(vatTotals: UblDocument['vatTotals']): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow>();
  for (const total of vatTotals) {
    const key = `${total.vat.category ?? ''} ${total.vat.category === NOT_SUBJECT ? '' : (total.vat.rateBp ?? 0)}`;
    const known = rows.get(key);
    const more = <T>(list: readonly T[], value: T | null): T[] => (value === null || list.includes(value) ? [...list] : [...list, value]);
    rows.set(key, {
      vat: total.vat,
      grounds: more(known?.grounds ?? [], total.vat.legalBasis),
      codes: more(known?.codes ?? [], total.vat.exemptionReasonCode),
      netCents: sumCents([known?.netCents ?? 0, total.netCents]),
      vatCents: sumCents([known?.vatCents ?? 0, total.vatCents]),
    });
  }
  return [...rows.values()];
}

// A side (BG-4 and BG-7): its name, its address, its VAT number (BT-31, BT-48) unless the document may not carry one,
// and its ЕИК as the identifier of its registration (BT-30, BT-47).
function party(side: UblParty, withVatNumber: boolean): string {
  return group(
    'Party',
    group('PartyName', el('Name', side.name)),
    group(
      'PostalAddress',
      el('StreetName', [side.street, side.streetNumber].map((part) => (part ?? '').trim()).join(' ')),
      el('CityName', side.city),
      el('PostalZone', side.postalCode),
      group('Country', el('IdentificationCode', side.country)),
    ),
    withVatNumber && side.vatNumber !== null ? group('PartyTaxScheme', el('CompanyID', side.vatNumber), TAX_SCHEME) : '',
    group('PartyLegalEntity', el('RegistrationName', side.name), el('CompanyID', side.eik)),
  );
}

// The UBL file of the document, or why it has none: a proforma, a draft and a void document have no file; neither has
// a document the standard cannot hold.
export function ublOf(document: UblDocument): UblAnswer {
  const { kind, currency } = document;
  const code = TYPE_CODE[kind];
  if (code === undefined) return { ok: false, code: 'NO_UBL', message: NO_UBL_FOR_PROFORMA_MESSAGE };
  if (document.status === 'draft') return { ok: false, code: 'NOT_ISSUED', message: NOT_ISSUED_MESSAGE };
  if (document.status === 'void') return { ok: false, code: 'DOCUMENT_VOID', message: DOCUMENT_VOID_MESSAGE };
  const categories = new Set([...document.lines, ...document.vatTotals].map((row) => row.vat.category));
  if (categories.has(null)) return { ok: false, code: 'NO_UBL', message: NO_UBL_WITHOUT_CATEGORY_MESSAGE };
  // Outside the scope of VAT stands alone in an invoice (BR-O-11 to BR-O-14).
  if (categories.has(NOT_SUBJECT) && categories.size > 1) return { ok: false, code: 'NO_UBL', message: NO_UBL_FOR_MIXED_NOT_SUBJECT_MESSAGE };
  // An invoice has the country of each side (BR-09, BR-11).
  if ((document.seller.country ?? '') === '' || (document.buyer.country ?? '') === '') {
    return { ok: false, code: 'NO_UBL', message: NO_UBL_WITHOUT_COUNTRY_MESSAGE };
  }

  const credit = kind === 'credit_note';
  const root = credit ? 'CreditNote' : 'Invoice';
  const money = ` currencyID="${currency}"`;
  // A document outside the scope of VAT carries the VAT number of neither side (BR-O-02): the company is named by its
  // ЕИК (BT-30), which is enough for the standard (BR-CO-26).
  const withVatNumbers = !categories.has(NOT_SUBJECT);
  const typeCode = el(`${root}TypeCode`, code);
  const notes = el('Note', document.reason) + el('Note', document.note);
  const taxPoint = el('TaxPointDate', document.taxEventDate);
  // UBL orders the head of the two documents differently, and a credit note has its due date with the payment.
  const head = credit ? taxPoint + typeCode + notes : el('DueDate', document.dueDate) + typeCode + notes + taxPoint;

  // Code 30 asks for the account (BR-61): a document paid by bank with no account says nothing of the payment.
  const byBank = document.paymentMethod === 'bank_transfer';
  const payment =
    byBank && document.iban === null
      ? ''
      : group(
          'PaymentMeans',
          el('PaymentMeansCode', PAYMENT_MEANS_CODE[document.paymentMethod]),
          credit ? el('PaymentDueDate', document.dueDate) : '',
          byBank ? group('PayeeFinancialAccount', el('ID', document.iban)) : '',
        );

  // EN 16931 asks for the due date (BT-9) or the terms of payment (BT-20) when there is something to pay (BR-CO-25);
  // ЗДДС чл. 114 asks for neither. A document without a due date says so in the terms, as its sheet does.
  const terms = document.dueDate === null && document.grossCents > 0 ? group('PaymentTerms', el('Note', `Срок за плащане: ${NO_DUE_DATE}`)) : '';

  // An intra-community supply has the day and the country of the delivery (BR-IC-11, BR-IC-12): the day of the tax
  // event and the country of the recipient.
  const delivery = categories.has(INTRA_COMMUNITY)
    ? group(
        'Delivery',
        el('ActualDeliveryDate', document.taxEventDate),
        group('DeliveryLocation', group('Address', group('Country', el('IdentificationCode', document.buyer.country)))),
      )
    : '';

  const subtotals = breakdownOf(document.vatTotals).map((row) =>
    group(
      'TaxSubtotal',
      el('TaxableAmount', decimalCents(row.netCents), money),
      el('TaxAmount', decimalCents(row.vatCents), money),
      group('TaxCategory', categoryOf(row.vat, el('TaxExemptionReasonCode', row.codes.length === 1 ? (row.codes[0] ?? null) : null) + el('TaxExemptionReason', row.grounds.join('; ')))),
    ),
  );
  // The VAT in the currency of the document with its rows, and for another currency the VAT in euro, the currency the
  // VAT is accounted in (BT-6 and BT-111).
  const inEuro = currency === EURO;
  const taxTotals =
    group('TaxTotal', el('TaxAmount', decimalCents(document.vatCents), money), ...subtotals) +
    (inEuro ? '' : group('TaxTotal', el('TaxAmount', decimalCents(document.vatEurCents), ` currencyID="${EURO}"`)));

  const lines = document.lines.map((line, index) =>
    group(
      `${root}Line`,
      el('ID', String(index + 1)),
      el(credit ? 'CreditedQuantity' : 'InvoicedQuantity', line.quantity, ` unitCode="${line.unitCode}"`),
      el('LineExtensionAmount', decimalCents(line.netCents), money),
      group('Item', el('Name', line.description), group('ClassifiedTaxCategory', categoryOf(line.vat))),
      group('Price', el('PriceAmount', line.unitPrice, money)),
    ),
  );

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`,
    el('CustomizationID', 'urn:cen.eu:en16931:2017'),
    el('ID', document.number),
    el('IssueDate', document.issueDate),
    head,
    el('DocumentCurrencyCode', currency),
    inEuro ? '' : el('TaxCurrencyCode', EURO),
    group('OrderReference', el('ID', document.orderReference)),
    document.corrects === null ? '' : group('BillingReference', group('InvoiceDocumentReference', el('ID', document.corrects.number), el('IssueDate', document.corrects.issueDate))),
    group('AccountingSupplierParty', party(document.seller, withVatNumbers)),
    group('AccountingCustomerParty', party(document.buyer, withVatNumbers)),
    delivery,
    payment,
    terms,
    taxTotals,
    group(
      'LegalMonetaryTotal',
      el('LineExtensionAmount', decimalCents(document.netCents), money),
      el('TaxExclusiveAmount', decimalCents(document.netCents), money),
      el('TaxInclusiveAmount', decimalCents(document.grossCents), money),
      el('PayableAmount', decimalCents(document.grossCents), money),
    ),
    ...lines,
    `</${root}>`,
    '',
  ];
  return { ok: true, xml: xml.filter((part, index) => part !== '' || index === xml.length - 1).join('\n') };
}
