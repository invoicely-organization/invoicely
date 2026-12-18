import {
  type Currency,
  type DocumentKind,
  type DocumentSheet,
  EURO,
  type InvoiceIssuer,
  type InvoiceParty,
  type InvoiceVatRow,
  type IssuedDocumentStatus,
  type PaymentMethod,
  type SalesDocumentEuro,
  type SheetParty,
  UNITS,
  type UnitCode,
  type VoidingProtocol,
  bgDate,
} from '@invoicely/shared';
import { formatCents, formatRateBp } from '../money/index.ts';

// The sheet of a sales document: everything that is printed on it (ЗДДС чл. 114, ал. 1 for an invoice, чл. 115 for a
// note), as ready texts in Bulgarian. The sheet on the screen and the PDF are both drawn from the answer and from
// nothing else, so the two never differ. Every sum comes ready, in cents of the currency of the document, and for
// another currency also in euro (чл. 114, ал. 5): nothing is worked out here.

// A calendar date as text, 'YYYY-MM-DD'.
type LocalDate = string;

export interface SheetLine {
  readonly description: string;
  readonly unitCode: UnitCode;
  // Decimals as text with a point, as the api keeps them.
  readonly quantity: string;
  readonly unitPrice: string;
  readonly rateBp: number | null;
  readonly netCents: number;
}

/** Another document the sheet names: the invoice of a note, the proforma of an invoice. */
export interface SheetLink {
  readonly number: string;
  readonly issueDate: LocalDate;
}

/** An issued or a void sales document as its sheet reads it: the two sides are the snapshots kept at „Издай“. */
export interface SheetDocument {
  readonly kind: DocumentKind;
  /** Why a void document is void; null for one that is not void. */
  readonly voidReason: string | null;
  readonly number: string;
  readonly issueDate: LocalDate;
  readonly taxEventDate: LocalDate;
  readonly dueDate: LocalDate | null;
  readonly paymentMethod: PaymentMethod;
  /** The number of the order of the client; null when the document has none. */
  readonly orderReference: string | null;
  readonly issuer: InvoiceIssuer;
  readonly recipient: InvoiceParty;
  readonly lines: readonly SheetLine[];
  readonly vatBreakdown: readonly InvoiceVatRow[];
  readonly totals: { readonly netCents: number; readonly vatCents: number; readonly grossCents: number };
  readonly currency: Currency;
  /** The base and the VAT in euro with the rate of the ECB they were turned by; null for a document in euro. */
  readonly euro: SalesDocumentEuro | null;
  /** Why a note is issued. */
  readonly reason: string | null;
  readonly note: string | null;
  readonly issuedByName: string | null;
  /** The invoice of a note. */
  readonly corrects: SheetLink | null;
  /** The proforma of an invoice made by one. */
  readonly basedOn: SheetLink | null;
}

// How the document is paid, as it is printed.
const PAYMENT_METHOD_TEXT: Readonly<Record<PaymentMethod, string>> = { bank_transfer: 'По банка', cash: 'В брой', card: 'С карта' };

// What each kind of sales document prints of its own: its title, its name inside a sentence, whether it is a tax
// document („ОРИГИНАЛ“ and the date of the tax event; a proforma is none) and the word on it once it is void.
interface KindTexts {
  readonly title: string;
  readonly name: string;
  readonly taxDocument: boolean;
  readonly voidStamp: string;
}
const KINDS: Partial<Record<DocumentKind, KindTexts>> = {
  invoice: { title: 'ФАКТУРА', name: 'Фактура', taxDocument: true, voidStamp: 'АНУЛИРАНА' },
  credit_note: { title: 'КРЕДИТНО ИЗВЕСТИЕ', name: 'Кредитно известие', taxDocument: true, voidStamp: 'АНУЛИРАНО' },
  debit_note: { title: 'ДЕБИТНО ИЗВЕСТИЕ', name: 'Дебитно известие', taxDocument: true, voidStamp: 'АНУЛИРАНО' },
  proforma: { title: 'ПРОФОРМА ФАКТУРА', name: 'Проформа фактура', taxDocument: false, voidStamp: 'АНУЛИРАНА' },
};

function kindTexts(kind: DocumentKind): KindTexts {
  const texts = KINDS[kind];
  if (texts === undefined) throw new Error(`Not a kind of sales document: ${kind}`);
  return texts;
}

// „№ 0000000101 от 05.11.2026“.
function numberAndDate(document: SheetLink): string {
  return `№ ${document.number} от ${bgDate(document.issueDate)}`;
}

const COLUMNS: DocumentSheet['columns'] = [
  { title: '№', align: 'left' },
  { title: 'Описание', align: 'left' },
  { title: 'Мярка', align: 'right' },
  { title: 'Количество', align: 'right' },
  { title: 'Ед. цена', align: 'right' },
  { title: 'ДДС', align: 'right' },
  { title: 'Стойност', align: 'right' },
];

// "10.5" is "10,5".
function decimalText(value: string): string {
  return value.replace('.', ',');
}

// The price of a unit with at least two decimals and its thousands set apart as in every other amount: "100" is
// "100,00", "33.3333" is "33,3333", "1250.5" is "1 250,50".
function unitPriceText(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ' ')},${fraction.padEnd(2, '0')}`;
}

// A rate of exchange as it is printed: "1.096800" is "1,0968".
function fxRateText(rate: string): string {
  // The zeros after the last digit of the fraction go; a rate always comes with its six decimals.
  return rate
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
    .replace('.', ',');
}

// A supply without a rate prints none.
function rateText(rateBp: number | null): string {
  return rateBp === null ? '' : formatRateBp(rateBp);
}

function unitText(code: UnitCode): string {
  return UNITS.find((unit) => unit.code === code)?.shortName ?? code;
}

// One side: its name, and its ЕИК, VAT number and address, each where it has one (чл. 114, ал. 1, т. 4, 5, 7 and 8).
function partyOf(label: string, side: InvoiceParty): SheetParty {
  return {
    label,
    name: side.name,
    details: [
      ...(side.eik === null ? [] : [`ЕИК: ${side.eik}`]),
      ...(side.vatNumber === null ? [] : [`ДДС №: ${side.vatNumber}`]),
      ...(side.address === null ? [] : [`Адрес: ${side.address}`]),
    ],
  };
}

/** What a document with something to pay and no due date says in the place of the date. */
export const NO_DUE_DATE = 'без срок';

/** The sheet of the document. */
export function documentSheet(document: SheetDocument): DocumentSheet {
  const { currency, euro, vatBreakdown } = document;
  const kind = kindTexts(document.kind);

  const facts = [
    { label: 'Номер', value: document.number },
    { label: 'Дата на издаване', value: bgDate(document.issueDate) },
    ...(kind.taxDocument ? [{ label: 'Дата на данъчното събитие', value: bgDate(document.taxEventDate) }] : []),
    // Of every kind, a credit note too: its UBL file carries the term (BT-9), and the sheet and the file say the same.
    // ЗДДС чл. 114 does not ask for one; a document with something to pay and none says so, as its UBL file does in
    // the terms of payment (BT-20, rule BR-CO-25 of EN 16931).
    ...(document.dueDate !== null
      ? [{ label: 'Срок за плащане', value: bgDate(document.dueDate) }]
      : document.totals.grossCents > 0
        ? [{ label: 'Срок за плащане', value: NO_DUE_DATE }]
        : []),
    { label: 'Начин на плащане', value: PAYMENT_METHOD_TEXT[document.paymentMethod] },
    ...(document.orderReference === null ? [] : [{ label: 'Поръчка №', value: document.orderReference }]),
  ];

  // The base of each VAT treatment and the tax of each rate (т. 12–15). A plain rate is named by it; a supply with a
  // ground by the title of its treatment. The tax is of the treatment, worked out once from its base (ADR-0006).
  const sums = [
    ...vatBreakdown.flatMap((row) => [
      {
        label: row.vatRateBp !== null && row.legalBasis === null ? `Данъчна основа ${rateText(row.vatRateBp)}` : row.title,
        value: formatCents(row.netCents),
        strong: false,
      },
      ...(row.vatRateBp !== null && row.vatRateBp > 0 ? [{ label: `ДДС ${rateText(row.vatRateBp)}`, value: formatCents(row.vatCents), strong: false }] : []),
    ]),
    { label: 'Общо ДДС', value: formatCents(document.totals.vatCents), strong: false },
    { label: 'Сума за плащане', value: `${formatCents(document.totals.grossCents)} ${currency}`, strong: true },
  ];

  // The bank account is printed on a document paid by bank.
  const byBank = document.paymentMethod === 'bank_transfer';
  // The base and the tax of a document in another currency are also in euro (чл. 114, ал. 5 and чл. 26, ал. 6), by
  // the rate the document keeps, printed with the day it is of: the last one the ECB published on the date of the tax
  // event or before it, and for a note the one of its invoice unless the one for its own date was chosen (ADR-0006).
  const remarks = [
    ...(currency === EURO || euro === null
      ? ['Всички суми са в евро (EUR).']
      : [
          `Сумите са в ${currency}.`,
          `Данъчна основа в евро: ${formatCents(euro.netCents)} EUR`,
          `ДДС в евро: ${formatCents(euro.vatCents)} EUR`,
          `Курс на ЕЦБ за ${bgDate(euro.rateDate)}: 1 EUR = ${fxRateText(euro.rate)} ${currency}`,
        ]),
    ...(byBank && document.issuer.iban !== null ? [`Банкова сметка (IBAN): ${document.issuer.iban}`] : []),
    ...(byBank && document.issuer.bankName !== null ? [`Банка: ${document.issuer.bankName}`] : []),
  ];
  // The ground of each supply without tax, once.
  const grounds = [...new Set(vatBreakdown.flatMap((row) => (row.legalBasis === null ? [] : [row.legalBasis])))];

  // A note names its invoice (чл. 115, ал. 4), an invoice made by a proforma its proforma.
  let link: string | null = null;
  if (document.corrects !== null) link = `Към фактура ${numberAndDate(document.corrects)}`;
  else if (document.basedOn !== null) link = `По проформа ${numberAndDate(document.basedOn)}`;

  return {
    title: kind.title,
    copy: kind.taxDocument ? 'ОРИГИНАЛ' : null,
    stamp: document.voidReason === null ? null : kind.voidStamp,
    voidReason: document.voidReason === null ? null : `Причина за анулиране: ${document.voidReason}`,
    link,
    facts,
    supplier: partyOf('Доставчик', document.issuer),
    recipient: partyOf('Получател', document.recipient),
    columns: COLUMNS,
    rows: document.lines.map((line, index) => [
      String(index + 1),
      line.description,
      unitText(line.unitCode),
      decimalText(line.quantity),
      unitPriceText(line.unitPrice),
      rateText(line.rateBp),
      formatCents(line.netCents),
    ]),
    sums,
    grounds: grounds.map((ground) => `Основание за неначисляване на ДДС: ${ground}`),
    remarks,
    reason: document.reason === null || document.reason.trim() === '' ? null : `Основание: ${document.reason}`,
    note: document.note === null || document.note.trim() === '' ? null : document.note,
    issuedBy: document.issuedByName === null ? null : `Съставил: ${document.issuedByName}`,
  };
}

/** A void number that fills a gap of the sequence, as its sheet reads it. */
export interface VoidedNumber {
  readonly kind: DocumentKind;
  readonly number: string;
  /** The day „Анулирай номера“ made it, in Sofia. */
  readonly voidedOn: LocalDate;
  readonly voidReason: string;
  /** The company whose number it is. */
  readonly issuer: InvoiceParty;
}

/**
 * The sheet of a void number that fills a gap (ADR-0001): the document the company keeps for the number (ППЗДДС
 * чл. 78, ал. 5). It names the company, the number, the day it was made void and the reason, under the stamp of a
 * void document. Nothing was issued with the number, so the sheet is no original and has no recipient, no lines and
 * no sums; the company is its „Издател“, not the supplier of anything.
 */
export function voidedNumberSheet(voided: VoidedNumber): DocumentSheet {
  const kind = kindTexts(voided.kind);
  return {
    title: kind.title,
    copy: null,
    stamp: kind.voidStamp,
    voidReason: `Причина за анулиране: ${voided.voidReason}`,
    link: null,
    facts: [
      { label: 'Номер', value: voided.number },
      { label: 'Дата на анулиране', value: bgDate(voided.voidedOn) },
    ],
    supplier: partyOf('Издател', voided.issuer),
    recipient: null,
    columns: [],
    rows: [],
    sums: [],
    grounds: [],
    remarks: [],
    reason: null,
    note: null,
    issuedBy: null,
  };
}

/** A void document as the protocol of its voiding reads it. */
export interface VoidedDocument {
  readonly kind: DocumentKind;
  readonly number: string;
  readonly issueDate: LocalDate;
  readonly voidReason: string;
  /** The day it was made void, in Sofia: the date of the protocol. */
  readonly voidedOn: LocalDate;
  readonly issuer: InvoiceParty;
  readonly recipient: InvoiceParty;
  /** The documents issued in its place; a draft made in its place is not one yet. */
  readonly replacements: readonly (SheetLink & { readonly kind: DocumentKind })[];
}

/**
 * Why a document has no protocol of a voiding; null when it has one. Only a void document has one, and never the void
 * invoice that fills a gap of the sequence: nothing was issued with its number.
 */
export function protocolRefusal(document: { readonly status: IssuedDocumentStatus; readonly fillsGap: boolean }): { readonly code: 'NOT_VOID' | 'FILLS_GAP'; readonly message: string } | null {
  if (document.status !== 'void') return { code: 'NOT_VOID', message: 'Протокол за анулиране има само анулиран документ' };
  if (document.fillsGap) return { code: 'FILLS_GAP', message: 'Този документ запълва пропуск в номерацията: с номера му нищо не е издавано и протокол няма' };
  return null;
}

/**
 * The protocol of the voiding of a document (ЗДДС чл. 116, ал. 4): the ground of the voiding, the number and the date
 * of the void document, the number and the date of the new document when one is issued, and a place for the signature
 * of each side.
 */
export function voidingProtocol(voided: VoidedDocument): VoidingProtocol {
  const named = (document: SheetLink & { readonly kind: DocumentKind }): string => `${kindTexts(document.kind).name} ${numberAndDate(document)}`;
  const replacements = voided.replacements.length === 0 ? ['не е издаден'] : voided.replacements.map(named);
  return {
    title: 'ПРОТОКОЛ ЗА АНУЛИРАНЕ',
    subtitle: 'по чл. 116, ал. 4 от ЗДДС',
    facts: [
      { label: 'Дата на протокола', value: bgDate(voided.voidedOn) },
      { label: 'Анулиран документ', value: named(voided) },
      { label: 'Основание за анулирането', value: voided.voidReason },
      ...replacements.map((value) => ({ label: 'Нов документ', value })),
    ],
    supplier: partyOf('Доставчик', voided.issuer),
    recipient: partyOf('Получател', voided.recipient),
    signatures: [
      { label: 'За доставчика', hint: 'име, длъжност, подпис' },
      { label: 'За получателя', hint: 'име, длъжност, подпис' },
    ],
  };
}
