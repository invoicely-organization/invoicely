// The PDF samples, made with pdfkit and the embedded Cyrillic font. Every text is placed at a fixed position without
// line breaks, so a document is always one page, and the footer is drawn last: it is the last text of the page.
import PDFDocument from 'pdfkit';
import { FOOTER, type InvoiceSample, type SampleFonts, type SamplePlaces, type ScanOfSeveralSample } from './data.ts';
import { formatCents, formatRateBp } from '@invoicely/domain/money';
import { formatDate } from './format.ts';

// The creation date of every PDF is fixed; with it the file id pdfkit derives is fixed too.
const CREATION_DATE = new Date(Date.UTC(2026, 11, 1, 0, 0, 0));

const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const FOOTER_Y = 805;

type Labels = {
  title: string;
  original: string;
  copy: string;
  number: string;
  issueDate: string;
  taxEventDate: string;
  supplier: string;
  buyer: string;
  eik: string;
  vatNumber: string;
  address: string;
  columns: [string, string, string, string, string, string, string, string];
  net: string;
  vat: string;
  gross: string;
  payment: string;
  currency: string;
  note: string;
};

const BG: Labels = {
  title: 'ФАКТУРА',
  original: 'ОРИГИНАЛ',
  copy: 'КОПИЕ',
  number: 'Номер:',
  issueDate: 'Дата на издаване:',
  taxEventDate: 'Дата на данъчното събитие:',
  supplier: 'Доставчик',
  buyer: 'Получател',
  eik: 'ЕИК:',
  vatNumber: 'ДДС №:',
  address: 'Адрес:',
  columns: ['№', 'Описание', 'Мярка', 'Количество', 'Ед. цена', 'Ставка', 'ДДС', 'Основа'],
  net: 'Данъчна основа:',
  vat: 'ДДС',
  gross: 'Сума за плащане:',
  payment: 'Начин на плащане:',
  currency: 'Всички суми са в евро (EUR).',
  note: '',
};

const EN: Labels = {
  title: 'INVOICE',
  original: 'ORIGINAL',
  copy: 'COPY',
  number: 'Invoice No.:',
  issueDate: 'Date of issue:',
  taxEventDate: 'Date of supply:',
  supplier: 'Seller',
  buyer: 'Buyer',
  eik: 'Reg. No.:',
  vatNumber: 'VAT ID:',
  address: 'Address:',
  columns: ['No.', 'Description', 'Unit', 'Qty', 'Unit price', 'VAT rate', 'VAT', 'Amount'],
  net: 'Net amount:',
  vat: 'VAT',
  gross: 'Total due:',
  payment: 'Payment:',
  currency: 'All amounts in euro (EUR).',
  note: 'Reverse charge: VAT to be accounted for by the recipient (Art. 196, Directive 2006/112/EC).',
};

// The table: x and width of each column; the first two are left aligned, the rest right aligned.
const COLUMNS: Array<{ x: number; width: number }> = [
  { x: LEFT, width: 20 },
  { x: 72, width: 170 },
  { x: 244, width: 40 },
  { x: 286, width: 54 },
  { x: 342, width: 52 },
  { x: 396, width: 40 },
  { x: 438, width: 45 },
  { x: 485, width: 60 },
];

function collect(doc: PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

const REGULAR = 'SampleSans';
const BOLD = 'SampleSansBold';

function newDocument(title: string, fontPath?: string): PDFDocument {
  return new PDFDocument({
    size: 'A4',
    margins: { top: 40, bottom: 20, left: LEFT, right: 50 },
    info: {
      Title: title,
      Author: 'Invoicely',
      Subject: FOOTER,
      Producer: 'Invoicely samples:generate',
      Creator: 'Invoicely samples:generate',
      CreationDate: CREATION_DATE,
    },
    // The embedded font is the only font of the document (pdfkit otherwise starts with Helvetica, without Cyrillic).
    ...(fontPath ? { font: fontPath } : {}),
  });
}

function at(doc: PDFDocument, text: string, x: number, y: number, size: number, width?: number, align?: 'left' | 'right' | 'center'): void {
  doc.fontSize(size).text(text, x, y, { lineBreak: false, ...(width ? { width } : {}), ...(align ? { align } : {}) });
}

// The places of the fields of an invoice on its sheet, in points of the sheet: what a scan would give as the place of
// each field. They are measured, never drawn: the bytes of the PDF do not know of them.
const round = (value: number): number => Math.round(value * 100) / 100;

// A sheet A4 in points, as pdfkit makes it.
const SHEET = { width: 595.28, height: 841.89 };

function newPlaces(): SamplePlaces {
  return { sheet: SHEET, fields: {} };
}

// Draws a text as `at` does and keeps where its value is as the place of `field`. `label` is the part of the text
// before the value („Номер: “): the place is of the value alone. The font is the one the text is drawn with.
function field(doc: PDFDocument, places: SamplePlaces, name: string, value: string, x: number, y: number, size: number, more: { label?: string; width?: number; align?: 'right' } = {}): void {
  const text = `${more.label ?? ''}${value}`;
  at(doc, text, x, y, size, more.width, more.align);
  doc.fontSize(size);
  const width = doc.widthOfString(value);
  const left = more.align === 'right' && more.width !== undefined ? x + more.width - width : x + doc.widthOfString(more.label ?? '');
  places.fields[name] = { x: round(left), y: round(y), width: round(width), height: round(doc.currentLineHeight()) };
}

export async function invoicePdf(sample: InvoiceSample, fonts: SampleFonts): Promise<{ bytes: Buffer; places: SamplePlaces[] }> {
  const l = sample.layout === 'invoice-en' ? EN : BG;
  const doc = newDocument(`${l.title} ${sample.values.number}`, fonts.regular);
  doc.registerFont(REGULAR, fonts.regular).registerFont(BOLD, fonts.bold);
  const done = collect(doc);
  const places = drawInvoice(doc, sample, l);
  doc.end();
  return { bytes: await done, places: [places] };
}

// dva-dokumenta.pdf: several invoices in one file, a page each, as a scanner feeds a pile of sheets.
export async function invoicesPdf(sample: ScanOfSeveralSample, fonts: SampleFonts): Promise<{ bytes: Buffer; places: SamplePlaces[] }> {
  const doc = newDocument(sample.title, fonts.regular);
  doc.registerFont(REGULAR, fonts.regular).registerFont(BOLD, fonts.bold);
  const done = collect(doc);
  const places = sample.documents.map((document, at) => {
    if (at > 0) doc.addPage();
    return drawInvoice(doc, document, BG);
  });
  doc.end();
  return { bytes: await done, places };
}

// One invoice on the page the document is at; the places of its fields on that page.
function drawInvoice(doc: PDFDocument, sample: Pick<InvoiceSample, 'values' | 'copy' | 'payment'>, l: Labels): SamplePlaces {
  const v = sample.values;
  const places = newPlaces();
  doc.fillColor('#000000').strokeColor('#000000').lineWidth(0.7);

  // Heading: наименование, номер, дати (ЗДДС чл. 114, ал. 1).
  doc.font(BOLD);
  field(doc, places, 'kind', l.title, LEFT, 40, 22);
  doc.font(REGULAR);
  at(doc, sample.copy ? l.copy : l.original, LEFT, 46, 14, WIDTH, 'right');
  field(doc, places, 'number', v.number, LEFT, 78, 11, { label: `${l.number} ` });
  field(doc, places, 'issueDate', formatDate(v.issueDate), LEFT, 94, 11, { label: `${l.issueDate} ` });
  field(doc, places, 'taxEventDate', formatDate(v.issueDate), LEFT, 110, 11, { label: `${l.taxEventDate} ` });

  // The two parties: име, адрес, ЕИК и ДДС номер.
  const parties: Array<[string, { name: string; eik: string; vatNumber: string; address: string }, number]> = [
    [l.supplier, v.supplier, LEFT],
    [l.buyer, v.buyer, 310],
  ];
  for (const [label, party, x] of parties) {
    let y = 145;
    at(doc, label, x, y, 9);
    y += 14;
    // Only the supplier is a field of the form of an expense; the buyer is drawn the same way, with no place kept.
    const kept = party === v.supplier ? places : newPlaces();
    field(doc, kept, 'supplierName', party.name, x, y, 11);
    y += 16;
    if (party.eik) {
      field(doc, kept, 'supplierEik', party.eik, x, y, 10, { label: `${l.eik} ` });
      y += 14;
    }
    if (party.vatNumber) {
      field(doc, kept, 'supplierVatNumber', party.vatNumber, x, y, 10, { label: `${l.vatNumber} ` });
      y += 14;
    }
    at(doc, `${l.address} ${party.address}`, x, y, 10);
  }

  // The lines: описание, количество, единична цена, ставка, ДДС, основа.
  let y = 245;
  doc.moveTo(LEFT, y - 4).lineTo(RIGHT, y - 4).stroke();
  l.columns.forEach((title, i) => {
    const c = COLUMNS[i];
    if (c) at(doc, title, c.x, y, 8, c.width, i < 2 ? 'left' : 'right');
  });
  y += 14;
  doc.moveTo(LEFT, y - 2).lineTo(RIGHT, y - 2).stroke();
  v.lines.forEach((line, n) => {
    const cells = [
      String(n + 1),
      line.description,
      line.unit,
      String(line.quantity),
      formatCents(line.unitPriceCents),
      formatRateBp(line.vatRateBp),
      formatCents(line.vatCents),
      formatCents(line.netCents),
    ];
    cells.forEach((text, i) => {
      const c = COLUMNS[i];
      if (!c) return;
      // The short description of the expense is read from the first line.
      if (n === 0 && i === 1) field(doc, places, 'description', text, c.x, y + 3, 9, { width: c.width });
      else at(doc, text, c.x, y + 3, 9, c.width, i < 2 ? 'left' : 'right');
    });
    y += 18;
  });
  doc.moveTo(LEFT, y + 2).lineTo(RIGHT, y + 2).stroke();

  // The totals as printed (for faktura-greshen-sbor.pdf they are wrong on purpose): основа, ДДС, сума за плащане.
  const rate = formatRateBp(v.lines[0]?.vatRateBp ?? 0);
  y += 16;
  // An invoice with several rates prints the base and the VAT of each rate: the sums of its lines of that rate.
  const rates = [...new Set(v.lines.map((line) => line.vatRateBp))];
  const ofRate = (rateBp: number, key: 'netCents' | 'vatCents'): number => v.lines.filter((line) => line.vatRateBp === rateBp).reduce((sum, line) => sum + line[key], 0);
  const totals: Array<[string, string]> = [
    ...(rates.length > 1
      ? rates.flatMap((rateBp): Array<[string, string]> => [
          [`${l.net.replace(':', '')} ${formatRateBp(rateBp)}:`, formatCents(ofRate(rateBp, 'netCents'))],
          [`${l.vat} ${formatRateBp(rateBp)}:`, formatCents(ofRate(rateBp, 'vatCents'))],
        ])
      : ([
          [l.net, formatCents(v.netCents)],
          [`${l.vat} ${rate}:`, formatCents(v.vatCents)],
        ] satisfies Array<[string, string]>)),
    [l.gross, `${formatCents(v.grossCents)} ${v.currency}`],
  ];
  // The sums are the lines by rate of the form, in the order of the rates: the base and the VAT of each, then the total.
  const names = [...rates.flatMap((_, place) => [`line-${place}-net`, `line-${place}-vat`]), 'gross'];
  for (const [place, [label, value]] of totals.entries()) {
    // The labels by rate are longer: they get a wider place, ending at the same edge.
    if (rates.length > 1) at(doc, label, 250, y, 11, 200, 'right');
    else at(doc, label, 330, y, 11, 120, 'right');
    field(doc, places, names[place] ?? 'gross', value, 455, y, 11, { width: 90, align: 'right' });
    y += 18;
  }

  y += 16;
  at(doc, `${l.payment} ${sample.payment}`, LEFT, y, 10);
  y += 15;
  at(doc, v.currency === 'USD' ? 'All amounts in US dollars (USD).' : l.currency, LEFT, y, 10);
  if (l.note) {
    y += 15;
    at(doc, l.note, LEFT, y, 10);
  }

  // At the bottom: the last text of the page.
  at(doc, FOOTER, LEFT, FOOTER_Y, 8, WIDTH, 'center');
  return places;
}

// nechetim.pdf: one blank page, no text and no font.
export async function blankPdf(): Promise<Buffer> {
  const doc = newDocument('nechetim');
  const done = collect(doc);
  doc.end();
  return done;
}
