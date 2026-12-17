// faktura-razmazan-nomer.png: the "photo" of an invoice, drawn with @napi-rs/canvas as kasov-bon.png is (the registered
// font only, a fixed `lang`, the pixels made black or white, so the bytes are the same on every machine), with a smudge
// over one digit of its number: the digit cannot be read from the image.
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import { formatCents, formatRateBp } from '@invoicely/domain/money';
import { FOOTER, type PhotoSample, type SampleFonts, type SamplePlaces } from './data.ts';
import { formatDate } from './format.ts';

const FAMILY = 'InvoicelySampleSans';
const WIDTH = 1240;
const HEIGHT = 1754;
const MARGIN = 90;

export function invoicePhotoPng(sample: PhotoSample, fonts: SampleFonts): { bytes: Buffer; places: SamplePlaces[] } {
  if (!GlobalFonts.registerFromPath(fonts.regular, FAMILY)) throw new Error(`cannot load the font ${fonts.regular}`);
  const v = sample.values;
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.lang = 'bg';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'alphabetic';

  function left(text: string, x: number, y: number, size: number): void {
    ctx.font = `${size}px ${FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(text, x, y);
  }
  function right(text: string, x: number, y: number, size: number): void {
    ctx.font = `${size}px ${FAMILY}`;
    ctx.textAlign = 'right';
    ctx.fillText(text, x, y);
  }
  // The places of the fields, in pixels of the picture: measured, never drawn. `label` is the part of the text before
  // the value; a text drawn to the right ends at `x`. A line of this font stands 0,95 of its size above its base line
  // and 0,25 below it.
  const places: SamplePlaces = { sheet: { width: WIDTH, height: HEIGHT }, fields: {} };
  function place(name: string, value: string, x: number, y: number, size: number, more: { label?: string; toRight?: boolean } = {}): void {
    ctx.font = `${size}px ${FAMILY}`;
    const width = ctx.measureText(value).width;
    const start = more.toRight === true ? x - width : x + ctx.measureText(more.label ?? '').width;
    places.fields[name] = { x: Math.round(start), y: Math.round(y - size * 0.95), width: Math.round(width), height: Math.round(size * 1.2) };
  }
  function rule(y: number): void {
    ctx.fillRect(MARGIN, y, WIDTH - 2 * MARGIN, 3);
  }

  left('ФАКТУРА', MARGIN, 150, 60);
  place('kind', 'ФАКТУРА', MARGIN, 150, 60);
  right('ОРИГИНАЛ', WIDTH - MARGIN, 150, 34);

  // The number, and the smudge over one of its digits: a blot that covers the digit whole.
  const label = 'Номер: ';
  left(`${label}${v.number}`, MARGIN, 230, 34);
  place('number', v.number, MARGIN, 230, 34, { label });
  ctx.font = `34px ${FAMILY}`;
  const before = ctx.measureText(`${label}${v.number.slice(0, sample.smudgedDigit)}`).width;
  const digit = ctx.measureText(v.number.charAt(sample.smudgedDigit)).width;
  ctx.beginPath();
  ctx.ellipse(MARGIN + before + digit / 2, 218, digit / 2 + 3, 21, 0, 0, 2 * Math.PI);
  ctx.fill();

  left(`Дата на издаване: ${formatDate(v.issueDate)}`, MARGIN, 280, 34);
  place('issueDate', formatDate(v.issueDate), MARGIN, 280, 34, { label: 'Дата на издаване: ' });
  left(`Дата на данъчното събитие: ${formatDate(v.issueDate)}`, MARGIN, 330, 34);
  place('taxEventDate', formatDate(v.issueDate), MARGIN, 330, 34, { label: 'Дата на данъчното събитие: ' });

  const parties: Array<[string, { name: string; eik: string; vatNumber: string; address: string }, number]> = [
    ['Доставчик', v.supplier, MARGIN],
    ['Получател', v.buyer, 660],
  ];
  for (const [title, party, x] of parties) {
    left(title, x, 430, 26);
    left(party.name, x, 475, 32);
    left(`ЕИК: ${party.eik}`, x, 520, 28);
    left(`ДДС №: ${party.vatNumber}`, x, 560, 28);
    left(`Адрес: ${party.address}`, x, 600, 24);
    if (party !== v.supplier) continue;
    place('supplierName', party.name, x, 475, 32);
    place('supplierEik', party.eik, x, 520, 28, { label: 'ЕИК: ' });
    place('supplierVatNumber', party.vatNumber, x, 560, 28, { label: 'ДДС №: ' });
  }

  rule(680);
  left('Описание', MARGIN, 725, 26);
  right('Количество', 760, 725, 26);
  right('Ставка', 900, 725, 26);
  right('Основа', WIDTH - MARGIN, 725, 26);
  rule(745);
  let y = 795;
  for (const line of v.lines) {
    left(line.description, MARGIN, y, 30);
    if (line === v.lines[0]) place('description', line.description, MARGIN, y, 30);
    right(String(line.quantity), 760, y, 30);
    right(formatRateBp(line.vatRateBp), 900, y, 30);
    right(formatCents(line.netCents), WIDTH - MARGIN, y, 30);
    y += 50;
  }
  rule(y - 20);

  y += 50;
  const totals: Array<[string, string]> = [
    ['Данъчна основа:', formatCents(v.netCents)],
    [`ДДС ${formatRateBp(v.lines[0]?.vatRateBp ?? 0)}:`, formatCents(v.vatCents)],
    ['Сума за плащане:', `${formatCents(v.grossCents)} ${v.currency}`],
  ];
  // The photo prints one rate: its base and its VAT are the one line by rate of the form.
  const names = ['line-0-net', 'line-0-vat', 'gross'];
  for (const [at, [title, value]] of totals.entries()) {
    right(title, 900, y, 34);
    right(value, WIDTH - MARGIN, y, 34);
    place(names[at] ?? 'gross', value, WIDTH - MARGIN, y, 34, { toRight: true });
    y += 54;
  }
  left(`Начин на плащане: ${sample.payment}`, MARGIN, y + 40, 28);
  left('Всички суми са в евро (EUR).', MARGIN, y + 85, 28);

  ctx.font = `24px ${FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText(FOOTER, WIDTH / 2, HEIGHT - 60);

  const image = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const dark = (px[i] ?? 255) + (px[i + 1] ?? 255) + (px[i + 2] ?? 255) < 3 * 128;
    const value = dark ? 0 : 255;
    px[i] = value;
    px[i + 1] = value;
    px[i + 2] = value;
    px[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return { bytes: canvas.toBuffer('image/png'), places: [places] };
}
