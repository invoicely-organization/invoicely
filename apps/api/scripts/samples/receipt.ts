// kasov-bon.png: the "photo" of a cash register receipt, drawn with @napi-rs/canvas. The text uses only the registered
// font, the portable renderer and a fixed `lang`, so it is drawn the same way on every OS; the pixels are then made
// black or white, which removes the one colour level x64 and arm64 may differ by on an edge pixel (К2, К3).
import { GlobalFonts, createCanvas } from '@napi-rs/canvas';
import { FOOTER, type ReceiptSample, type SampleFonts } from './data.ts';
import { formatCents, formatRateBp } from '@invoicely/domain/money';
import { formatDate } from './format.ts';

const FAMILY = 'InvoicelySampleSans';
const WIDTH = 820; // К12: at least 800 px
const HEIGHT = 1300;
const MARGIN = 60;

export function receiptPng(sample: ReceiptSample, fonts: SampleFonts): Buffer {
  if (!GlobalFonts.registerFromPath(fonts.regular, FAMILY)) throw new Error(`cannot load the font ${fonts.regular}`);
  const v = sample.values;
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.lang = 'bg';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'alphabetic';

  let y = 90;
  function center(text: string, size: number, gap = size + 14): void {
    ctx.font = `${size}px ${FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(text, WIDTH / 2, y);
    y += gap;
  }
  function row(left: string, right: string, size = 30, gap = 46): void {
    ctx.font = `${size}px ${FAMILY}`;
    ctx.textAlign = 'left';
    ctx.fillText(left, MARGIN, y);
    ctx.textAlign = 'right';
    ctx.fillText(right, WIDTH - MARGIN, y);
    y += gap;
  }
  function rule(): void {
    ctx.fillRect(MARGIN, y - 22, WIDTH - 2 * MARGIN, 3);
    y += 20;
  }

  center(v.supplier.name, 40, 54);
  center(v.supplier.address, 28);
  center(`ЕИК: ${v.supplier.eik}`, 28);
  center(`ИН по ЗДДС: ${v.supplier.vatNumber}`, 28, 60);
  center('КАСОВ БОН', 36, 64);
  rule();

  v.lines.forEach((line, i) => {
    const gross = sample.grossLines[i];
    if (!gross) throw new Error(`no gross price for line ${i + 1} of ${sample.file}`);
    if (line.quantity !== 1) row(`  ${line.quantity} x ${formatCents(gross.unitCents)}`, '', 26, 36);
    row(line.description, `${formatCents(gross.totalCents)} Б`);
  });
  rule();

  const rate = formatRateBp(v.lines[0]?.vatRateBp ?? 0);
  row('Основа', formatCents(v.netCents));
  row(`ДДС Б ${rate}`, formatCents(v.vatCents));
  row('ОБЩА СУМА', `${formatCents(v.grossCents)} EUR`, 38, 58);
  row('В брой', formatCents(v.grossCents));
  rule();
  row(`Касов бон № ${v.number}`, '', 26, 38);
  row(formatDate(v.issueDate), sample.time, 26, 38);

  // К10: най-долу.
  ctx.font = `24px ${FAMILY}`;
  ctx.textAlign = 'center';
  ctx.fillText(FOOTER, WIDTH / 2, HEIGHT - 40);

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
  return canvas.toBuffer('image/png');
}
