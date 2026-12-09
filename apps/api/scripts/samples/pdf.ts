// The PDF samples, made with pdfkit and the embedded Cyrillic font. Every text is placed at a fixed position without
// line breaks, so a document is always one page, and the footer is drawn last (К10: it is the last text of the page).
import PDFDocument from 'pdfkit';
import { FOOTER, type InvoiceSample, type SampleFonts } from './data.ts';
import { formatCents, formatRateBp } from '@invoicely/domain/money';
import { formatDate } from './format.ts';

// К2: the creation date of every PDF is fixed; with it the file id pdfkit derives is fixed too.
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

export async function invoicePdf(sample: InvoiceSample, fonts: SampleFonts): Promise<Buffer> {
  const v = sample.values;
  const l = sample.layout === 'invoice-en' ? EN : BG;
  const doc = newDocument(`${l.title} ${v.number}`, fonts.regular);
  doc.registerFont(REGULAR, fonts.regular).registerFont(BOLD, fonts.bold);
  const done = collect(doc);
  doc.fillColor('#000000').strokeColor('#000000').lineWidth(0.7);

  // Heading: наименование, номер, дати (ЗДДС чл. 114, ал. 1).
  doc.font(BOLD);
  at(doc, l.title, LEFT, 40, 22);
  doc.font(REGULAR);
  at(doc, sample.copy ? l.copy : l.original, LEFT, 46, 14, WIDTH, 'right');
  at(doc, `${l.number} ${v.number}`, LEFT, 78, 11);
  at(doc, `${l.issueDate} ${formatDate(v.issueDate)}`, LEFT, 94, 11);
  at(doc, `${l.taxEventDate} ${formatDate(v.issueDate)}`, LEFT, 110, 11);

  // The two parties: име, адрес, ЕИК и ДДС номер.
  const parties: Array<[string, { name: string; eik: string; vatNumber: string; address: string }, number]> = [
    [l.supplier, v.supplier, LEFT],
    [l.buyer, v.buyer, 310],
  ];
  for (const [label, party, x] of parties) {
    let y = 145;
    at(doc, label, x, y, 9);
    y += 14;
    at(doc, party.name, x, y, 11);
    y += 16;
    if (party.eik) {
      at(doc, `${l.eik} ${party.eik}`, x, y, 10);
      y += 14;
    }
    if (party.vatNumber) {
      at(doc, `${l.vatNumber} ${party.vatNumber}`, x, y, 10);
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
      if (c) at(doc, text, c.x, y + 3, 9, c.width, i < 2 ? 'left' : 'right');
    });
    y += 18;
  });
  doc.moveTo(LEFT, y + 2).lineTo(RIGHT, y + 2).stroke();

  // The totals as printed (for faktura-greshen-sbor.pdf they are wrong on purpose): основа, ДДС, сума за плащане.
  const rate = formatRateBp(v.lines[0]?.vatRateBp ?? 0);
  y += 16;
  const totals: Array<[string, string]> = [
    [l.net, formatCents(v.netCents)],
    [`${l.vat} ${rate}:`, formatCents(v.vatCents)],
    [l.gross, `${formatCents(v.grossCents)} EUR`],
  ];
  for (const [label, value] of totals) {
    at(doc, label, 330, y, 11, 120, 'right');
    at(doc, value, 455, y, 11, 90, 'right');
    y += 18;
  }

  y += 16;
  at(doc, `${l.payment} ${sample.payment}`, LEFT, y, 10);
  y += 15;
  at(doc, l.currency, LEFT, y, 10);
  if (l.note) {
    y += 15;
    at(doc, l.note, LEFT, y, 10);
  }

  // К10: най-долу, the last text of the page.
  at(doc, FOOTER, LEFT, FOOTER_Y, 8, WIDTH, 'center');
  doc.end();
  return done;
}

// nechetim.pdf: one blank page, no text and no font.
export async function blankPdf(): Promise<Buffer> {
  const doc = newDocument('nechetim');
  const done = collect(doc);
  doc.end();
  return done;
}
