import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { DocumentSheet, SheetParty, VoidingProtocol } from '@invoicely/shared';

// The PDF of a sales document and of the protocol of a voiding, drawn with pdfkit and the embedded Cyrillic font of
// apps/api/assets/fonts. Only the layout is here: every text comes ready in the sheet of the document (documentSheet
// of packages/domain), the same one the screen shows, and nothing is printed that the sheet does not carry.

// What the file says about itself, not printed on the page. `createdAt` is the moment of „Издай“, or of „Анулирай“
// for a void document and its protocol: the same document always gives the same bytes.
export interface PdfFileInfo {
  readonly title: string;
  readonly author: string;
  readonly createdAt: Date;
}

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
// The facts of the heading leave the right corner to „ОРИГИНАЛ“.
const FACTS_WIDTH = 330;
const BLACK = '#000000';
// The stamp of a void document: red, and as dark as black on a printer without colours.
const STAMP_RED = '#B91C1C';

const SIZE = { stamp: 34, title: 22, original: 14, heading: 11, text: 10, small: 8 } as const;

// The table of the lines: where each column of the sheet stands. Its heads and its alignment are the sheet's.
const COLUMNS = [
  { x: LEFT, width: 20 },
  { x: 72, width: 190 },
  { x: 264, width: 40 },
  { x: 306, width: 60 },
  { x: 368, width: 60 },
  { x: 430, width: 40 },
  { x: 472, width: 73 },
] as const;
const DESCRIPTION_COLUMN = 1;

type Align = 'left' | 'right' | 'center';

// Writes `text` in a box `width` wide, on as many rows as it needs; the y under it.
function write(doc: PDFDocument, text: string, x: number, y: number, size: number, width: number, align: Align = 'left'): number {
  doc.fontSize(size).text(text, x, y, { width, align });
  return y + doc.heightOfString(text, { width });
}

function rule(doc: PDFDocument, y: number): void {
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).stroke();
}

function collect(doc: PDFDocument): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
}

// One side: its name and its lines (ЗДДС чл. 114, ал. 1, т. 4, 5, 7 and 8); the y under it.
function party(doc: PDFDocument, side: SheetParty, x: number, top: number): number {
  let y = write(doc, side.label, x, top, SIZE.small, PARTY_WIDTH) + 2;
  doc.font(BOLD);
  y = write(doc, side.name, x, y, SIZE.heading, PARTY_WIDTH) + 2;
  doc.font(REGULAR);
  for (const detail of side.details) y = write(doc, detail, x, y, SIZE.text, PARTY_WIDTH);
  return y;
}

function tableHead(doc: PDFDocument, columns: DocumentSheet['columns'], top: number): number {
  rule(doc, top);
  COLUMNS.forEach((column, index) => {
    write(doc, columns[index]?.title ?? '', column.x, top + 4, SIZE.small, column.width, columns[index]?.align ?? 'left');
  });
  rule(doc, top + 18);
  return top + 22;
}

// A new A4 file with the embedded font, and the promise of its bytes.
function start(info: PdfFileInfo): { doc: PDFDocument; done: Promise<Uint8Array> } {
  const regular = join(FONT_DIR, 'DejaVuSans.ttf');
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP, bottom: 20, left: LEFT, right: LEFT },
    info: { Title: info.title, Author: info.author, Producer: 'Invoicely', Creator: 'Invoicely', CreationDate: info.createdAt },
    // The embedded font is the only font of the document (pdfkit otherwise starts with Helvetica, without Cyrillic).
    font: regular,
  });
  doc.registerFont(REGULAR, regular).registerFont(BOLD, join(FONT_DIR, 'DejaVuSans-Bold.ttf'));
  const done = collect(doc);
  doc.fillColor(BLACK).strokeColor(BLACK).lineWidth(0.7);
  return { doc, done };
}

/** The PDF of the sheet of a sales document. */
export async function renderDocumentPdf(sheet: DocumentSheet, info: PdfFileInfo): Promise<Uint8Array> {
  const { doc, done } = start(info);

  // The heading: the name of the document and „ОРИГИНАЛ“. Under it, on a void one, the stamp: „АНУЛИРАНА“ across
  // the page in a thick red frame, the largest text of the sheet, so nobody takes the document for a valid one.
  doc.font(BOLD);
  write(doc, sheet.title, LEFT, TOP, SIZE.title, WIDTH);
  doc.font(REGULAR);
  if (sheet.copy !== null) write(doc, sheet.copy, LEFT, TOP + 6, SIZE.original, WIDTH, 'right');
  let y = TOP + 38;
  if (sheet.stamp !== null) {
    doc.font(BOLD).fontSize(SIZE.stamp).fillColor(STAMP_RED).strokeColor(STAMP_RED).lineWidth(3);
    doc.rect(LEFT + 1.5, y, WIDTH - 3, 56).stroke();
    doc.text(sheet.stamp, LEFT, y + 9, { width: WIDTH, align: 'center' });
    doc.font(REGULAR).fillColor(BLACK).strokeColor(BLACK).lineWidth(0.7);
    y += 70;
  }
  if (sheet.link !== null) y = write(doc, sheet.link, LEFT, y, SIZE.heading, FACTS_WIDTH) + 2;
  for (const fact of sheet.facts) y = write(doc, `${fact.label}: ${fact.value}`, LEFT, y, SIZE.heading, FACTS_WIDTH) + 2;
  if (sheet.voidReason !== null) {
    doc.font(BOLD);
    y = write(doc, sheet.voidReason, LEFT, y + 4, SIZE.heading, WIDTH) + 2;
    doc.font(REGULAR);
  }

  y += 14;
  y = Math.max(party(doc, sheet.supplier, LEFT, y), sheet.recipient === null ? y : party(doc, sheet.recipient, SECOND_PARTY_X, y)) + 18;

  // A sheet without a table (a void number that fills a gap) ends here: it has no lines, no sums and nothing under
  // them.
  if (sheet.columns.length === 0) {
    doc.end();
    return done;
  }

  // The lines: what is sold, how much, at what price and rate (чл. 114, ал. 1, т. 9, 10 and 12).
  y = tableHead(doc, sheet.columns, y);
  for (const row of sheet.rows) {
    doc.fontSize(SIZE.text);
    const height = doc.heightOfString(row[DESCRIPTION_COLUMN] ?? '', { width: COLUMNS[DESCRIPTION_COLUMN].width });
    if (y + height > PAGE_END) {
      doc.addPage();
      y = tableHead(doc, sheet.columns, TOP);
    }
    COLUMNS.forEach((column, cell) => {
      write(doc, row[cell] ?? '', column.x, y, SIZE.text, column.width, sheet.columns[cell]?.align ?? 'left');
    });
    y += height + 6;
  }
  rule(doc, y);

  // The sums (т. 12–15), the grounds of the supplies without tax, and what stands under them.
  const closing = 26 + sheet.sums.length * 17 + sheet.grounds.length * 14 + (sheet.remarks.length + 4) * 16 + 40;
  if (y + closing > PAGE_END) {
    doc.addPage();
    y = TOP;
  }
  y += 12;
  for (const sum of sheet.sums) {
    doc.font(sum.strong ? BOLD : REGULAR);
    write(doc, `${sum.label}:`, LEFT, y, SIZE.heading, 395, 'right');
    write(doc, sum.value, 450, y, SIZE.heading, RIGHT - 450, 'right');
    doc.font(REGULAR);
    y += 17;
  }
  for (const ground of sheet.grounds) y = write(doc, ground, LEFT, y, SIZE.small, WIDTH, 'right') + 3;

  y += 10;
  for (const remark of sheet.remarks) y = write(doc, remark, LEFT, y, SIZE.text, WIDTH) + 2;
  if (sheet.reason !== null) y = write(doc, sheet.reason, LEFT, y + 8, SIZE.text, WIDTH) + 2;
  if (sheet.note !== null) y = write(doc, sheet.note, LEFT, y + 8, SIZE.text, WIDTH) + 2;
  if (sheet.issuedBy !== null) write(doc, sheet.issuedBy, LEFT, y + 12, SIZE.text, WIDTH);

  doc.end();
  return done;
}

/** The PDF of the protocol of the voiding of a document (ЗДДС чл. 116, ал. 4). */
export async function renderVoidingProtocolPdf(protocol: VoidingProtocol, info: PdfFileInfo): Promise<Uint8Array> {
  const { doc, done } = start(info);

  doc.font(BOLD);
  let y = write(doc, protocol.title, LEFT, TOP, SIZE.title, WIDTH) + 2;
  doc.font(REGULAR);
  y = write(doc, protocol.subtitle, LEFT, y, SIZE.heading, WIDTH) + 20;

  y = Math.max(party(doc, protocol.supplier, LEFT, y), party(doc, protocol.recipient, SECOND_PARTY_X, y)) + 22;
  rule(doc, y);
  y += 14;
  for (const fact of protocol.facts) y = write(doc, `${fact.label}: ${fact.value}`, LEFT, y, SIZE.heading, WIDTH) + 6;

  // A line for each side to sign on, with what is written by hand under it.
  y += 70;
  protocol.signatures.forEach((signature, index) => {
    const x = index === 0 ? LEFT : SECOND_PARTY_X;
    write(doc, `${signature.label}:`, x, y, SIZE.heading, PARTY_WIDTH);
    doc.moveTo(x, y + 50).lineTo(x + PARTY_WIDTH, y + 50).stroke();
    write(doc, signature.hint, x, y + 54, SIZE.small, PARTY_WIDTH);
  });

  doc.end();
  return done;
}
