import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { formatCents, formatRateBp } from '@invoicely/domain/money';
import {
  type Currency,
  EURO,
  type InvoiceIssuer,
  type InvoiceParty,
  type InvoiceVatRow,
  type PaymentMethod,
  type SalesDocumentEuro,
  UNITS,
  type UnitCode,
  bgDate,
} from '@invoicely/shared';

// The PDF of an issued invoice (ЗДДС чл. 114, ал. 1: what an invoice carries), drawn with pdfkit and the
// embedded Cyrillic font of apps/api/assets/fonts. Only the layout is here: every sum comes ready, in cents of the
// currency of the document, and for another currency also in euro (чл. 114, ал. 5).

export interface InvoicePdfLine {
  readonly description: string;
  readonly unitCode: UnitCode;
  // Decimals as text with a point, as the api gives them.
  readonly quantity: string;
  readonly unitPrice: string;
  readonly rateBp: number | null;
  readonly netCents: number;
}

export interface InvoicePdfData {
  readonly number: string;
  readonly issueDate: string;
  readonly taxEventDate: string;
  readonly dueDate: string | null;
  readonly paymentMethod: PaymentMethod;
  // The number of the order of the client; null when the document has none.
  readonly orderReference: string | null;
  // The moment of „Издай“: the creation date of the file, so the same invoice always gives the same bytes.
  readonly issuedAt: Date;
  readonly issuedByName: string | null;
  readonly issuer: InvoiceIssuer;
  readonly recipient: InvoiceParty;
  readonly lines: readonly InvoicePdfLine[];
  readonly vatBreakdown: readonly InvoiceVatRow[];
  readonly netCents: number;
  readonly vatCents: number;
  readonly grossCents: number;
  readonly currency: Currency;
  // The base and the VAT in euro with the rate of the ECB they were turned by; null for a document in euro.
  readonly euro: SalesDocumentEuro | null;
  readonly note: string | null;
}

// How the document is paid, as it is printed.
const PAYMENT_METHOD_TEXT: Readonly<Record<PaymentMethod, string>> = { bank_transfer: 'По банка', cash: 'В брой', card: 'С карта' };

// From src/modules/invoicing and from dist/modules/invoicing alike: apps/api/assets/fonts.
const FONT_DIR = join(__dirname, '../../../assets/fonts');
const REGULAR = 'InvoiceSans';
const BOLD = 'InvoiceSansBold';

// A4 in points.
const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const TOP = 40;
const PAGE_END = 780;
const PARTY_WIDTH = 235;
const SECOND_PARTY_X = RIGHT - PARTY_WIDTH;
const BLACK = '#000000';

const SIZE = { title: 22, original: 14, heading: 11, text: 10, small: 8 } as const;

// The table of the lines: the first two columns are left aligned, the rest right aligned.
const COLUMNS = [
  { title: '№', x: LEFT, width: 20 },
  { title: 'Описание', x: 72, width: 190 },
  { title: 'Мярка', x: 264, width: 40 },
  { title: 'Количество', x: 306, width: 60 },
  { title: 'Ед. цена', x: 368, width: 60 },
  { title: 'ДДС', x: 430, width: 40 },
  { title: 'Стойност', x: 472, width: 73 },
] as const;
const LEFT_ALIGNED_COLUMNS = 2;

type Align = 'left' | 'right';

// Writes `text` in a box `width` wide, on as many rows as it needs; the y under it.
function write(doc: PDFDocument, text: string, x: number, y: number, size: number, width: number, align: Align = 'left'): number {
  doc.fontSize(size).text(text, x, y, { width, align });
  return y + doc.heightOfString(text, { width });
}

function rule(doc: PDFDocument, y: number): void {
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).stroke();
}

// "10.5" is "10,5".
function decimalText(value: string): string {
  return value.replace('.', ',');
}

// The price of a unit with at least two decimals: "100" is "100,00", "33.3333" is "33,3333".
function unitPriceText(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  return `${whole},${fraction.padEnd(2, '0')}`;
}

// A rate of exchange as it is printed: "1.096800" is "1,0968".
function fxRateText(rate: string): string {
  // The zeros after the last digit of the fraction go; a rate always comes with its six decimals.
  return rate.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
}

// A supply without a rate prints none.
function rateText(rateBp: number | null): string {
  return rateBp === null ? '' : formatRateBp(rateBp);
}

function unitText(code: UnitCode): string {
  return UNITS.find((unit) => unit.code === code)?.shortName ?? code;
}

function collect(doc: PDFDocument): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
}

// One side of the invoice: its name, ЕИК, VAT number and address (ЗДДС чл. 114, ал. 1, т. 4, 5, 7 and 8); the y under it.
function party(doc: PDFDocument, label: string, side: InvoiceParty, x: number, top: number): number {
  let y = write(doc, label, x, top, SIZE.small, PARTY_WIDTH) + 2;
  doc.font(BOLD);
  y = write(doc, side.name, x, y, SIZE.heading, PARTY_WIDTH) + 2;
  doc.font(REGULAR);
  if (side.eik !== null) y = write(doc, `ЕИК: ${side.eik}`, x, y, SIZE.text, PARTY_WIDTH);
  if (side.vatNumber !== null) y = write(doc, `ДДС №: ${side.vatNumber}`, x, y, SIZE.text, PARTY_WIDTH);
  if (side.address !== null) y = write(doc, `Адрес: ${side.address}`, x, y, SIZE.text, PARTY_WIDTH);
  return y;
}

function tableHead(doc: PDFDocument, top: number): number {
  rule(doc, top);
  COLUMNS.forEach((column, index) => {
    write(doc, column.title, column.x, top + 4, SIZE.small, column.width, index < LEFT_ALIGNED_COLUMNS ? 'left' : 'right');
  });
  rule(doc, top + 18);
  return top + 22;
}

export async function renderInvoicePdf(invoice: InvoicePdfData): Promise<Uint8Array> {
  const regular = join(FONT_DIR, 'DejaVuSans.ttf');
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: 20, left: LEFT, right: LEFT },
    info: { Title: `ФАКТУРА ${invoice.number}`, Author: invoice.issuer.name, Producer: 'Invoicely', Creator: 'Invoicely', CreationDate: invoice.issuedAt },
    // The embedded font is the only font of the document (pdfkit otherwise starts with Helvetica, without Cyrillic).
    font: regular,
  });
  doc.registerFont(REGULAR, regular).registerFont(BOLD, join(FONT_DIR, 'DejaVuSans-Bold.ttf'));
  const done = collect(doc);
  doc.fillColor(BLACK).strokeColor(BLACK).lineWidth(0.7);

  // The heading: the name of the document, its number and its dates (чл. 114, ал. 1, т. 1, 2, 3 and 11).
  doc.font(BOLD);
  write(doc, 'ФАКТУРА', LEFT, TOP, SIZE.title, WIDTH);
  doc.font(REGULAR);
  write(doc, 'ОРИГИНАЛ', LEFT, TOP + 6, SIZE.original, WIDTH, 'right');
  let y = TOP + 38;
  y = write(doc, `Номер: ${invoice.number}`, LEFT, y, SIZE.heading, WIDTH) + 2;
  y = write(doc, `Дата на издаване: ${bgDate(invoice.issueDate)}`, LEFT, y, SIZE.heading, WIDTH) + 2;
  y = write(doc, `Дата на данъчното събитие: ${bgDate(invoice.taxEventDate)}`, LEFT, y, SIZE.heading, WIDTH) + 2;
  if (invoice.dueDate !== null) y = write(doc, `Срок за плащане: ${bgDate(invoice.dueDate)}`, LEFT, y, SIZE.heading, WIDTH) + 2;
  y = write(doc, `Начин на плащане: ${PAYMENT_METHOD_TEXT[invoice.paymentMethod]}`, LEFT, y, SIZE.heading, WIDTH) + 2;
  if (invoice.orderReference !== null) y = write(doc, `Поръчка №: ${invoice.orderReference}`, LEFT, y, SIZE.heading, WIDTH) + 2;

  y += 14;
  y = Math.max(party(doc, 'Доставчик', invoice.issuer, LEFT, y), party(doc, 'Получател', invoice.recipient, SECOND_PARTY_X, y)) + 18;

  // The lines: what is sold, how much, at what price and rate (чл. 114, ал. 1, т. 9, 10 and 12).
  y = tableHead(doc, y);
  invoice.lines.forEach((line, index) => {
    doc.fontSize(SIZE.text);
    const height = doc.heightOfString(line.description, { width: COLUMNS[1].width });
    if (y + height > PAGE_END) {
      doc.addPage();
      y = tableHead(doc, TOP);
    }
    const cells = [
      String(index + 1),
      line.description,
      unitText(line.unitCode),
      decimalText(line.quantity),
      unitPriceText(line.unitPrice),
      rateText(line.rateBp),
      formatCents(line.netCents),
    ];
    COLUMNS.forEach((column, cell) => {
      write(doc, cells[cell] ?? '', column.x, y, SIZE.text, column.width, cell < LEFT_ALIGNED_COLUMNS ? 'left' : 'right');
    });
    y += height + 6;
  });
  rule(doc, y);

  // The sums (т. 12–15): the base of each VAT treatment, the tax of each rate, the whole tax and what is paid, then the
  // ground of each supply without tax. The tax is of the treatment, worked out once from its base (ADR-0006).
  const grounds = [...new Set(invoice.vatBreakdown.flatMap((row) => (row.legalBasis === null ? [] : [row.legalBasis])))];
  const closing = 60 + invoice.vatBreakdown.length * 34 + grounds.length * 14 + 110 + (invoice.euro === null ? 0 : 30);
  if (y + closing > PAGE_END) {
    doc.addPage();
    y = TOP;
  }
  y += 12;
  const sum = (label: string, value: string, bold = false): void => {
    doc.font(bold ? BOLD : REGULAR);
    write(doc, label, LEFT, y, SIZE.heading, 395, 'right');
    write(doc, value, 450, y, SIZE.heading, RIGHT - 450, 'right');
    doc.font(REGULAR);
    y += 17;
  };
  for (const row of invoice.vatBreakdown) {
    // A plain rate is named by it; a supply with a ground by the title of its treatment.
    sum(row.vatRateBp !== null && row.legalBasis === null ? `Данъчна основа ${rateText(row.vatRateBp)}:` : `${row.title}:`, formatCents(row.netCents));
    if (row.vatRateBp !== null && row.vatRateBp > 0) sum(`ДДС ${rateText(row.vatRateBp)}:`, formatCents(row.vatCents));
  }
  sum('Общо ДДС:', formatCents(invoice.vatCents));
  sum('Сума за плащане:', `${formatCents(invoice.grossCents)} ${invoice.currency}`, true);
  for (const ground of grounds) y = write(doc, `Основание за неначисляване на ДДС: ${ground}`, LEFT, y, SIZE.small, WIDTH, 'right') + 3;

  y += 10;
  if (invoice.currency === EURO || invoice.euro === null) {
    y = write(doc, 'Всички суми са в евро (EUR).', LEFT, y, SIZE.text, WIDTH) + 2;
  } else {
    // The base and the tax of a document in another currency are also in euro, by the last rate the ECB published on
    // the date of the tax event or before it (чл. 114, ал. 5 and чл. 26, ал. 6).
    const { euro } = invoice;
    y = write(doc, `Сумите са в ${invoice.currency}.`, LEFT, y, SIZE.text, WIDTH) + 2;
    y = write(doc, `Данъчна основа в евро: ${formatCents(euro.netCents)} EUR`, LEFT, y, SIZE.text, WIDTH) + 2;
    y = write(doc, `ДДС в евро: ${formatCents(euro.vatCents)} EUR`, LEFT, y, SIZE.text, WIDTH) + 2;
    y = write(doc, `Курс на ЕЦБ за ${bgDate(euro.rateDate)}: 1 EUR = ${fxRateText(euro.rate)} ${invoice.currency}`, LEFT, y, SIZE.text, WIDTH) + 2;
  }
  // The bank account is printed on a document paid by bank.
  const byBank = invoice.paymentMethod === 'bank_transfer';
  if (byBank && invoice.issuer.iban !== null) y = write(doc, `Банкова сметка (IBAN): ${invoice.issuer.iban}`, LEFT, y, SIZE.text, WIDTH) + 2;
  if (byBank && invoice.issuer.bankName !== null) y = write(doc, `Банка: ${invoice.issuer.bankName}`, LEFT, y, SIZE.text, WIDTH) + 2;
  if (invoice.note !== null && invoice.note.trim() !== '') y = write(doc, invoice.note, LEFT, y + 8, SIZE.text, WIDTH) + 2;
  if (invoice.issuedByName !== null) write(doc, `Съставил: ${invoice.issuedByName}`, LEFT, y + 12, SIZE.text, WIDTH);

  doc.end();
  return done;
}
