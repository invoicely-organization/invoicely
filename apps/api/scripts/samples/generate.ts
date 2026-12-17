// `pnpm --filter @invoicely/api samples:generate`: writes the fourteen made-up sample documents and samples.json
// into apps/api/fixtures/documents/samples/, or into SAMPLES_OUT_DIR (an absolute folder) when it is set, and the
// documents of „Фючър Екс“ (futurex.ts) with their own samples.json into its folder `futurex`. A development
// script, not part of the api process. The output is the same byte for byte on every run: fixed dates, no
// random values. The files are never edited by hand; change data.ts and run the command again.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUTUREX_SAMPLES } from './futurex.ts';
import { SAMPLES, type InvoiceSample, type SampleDocument, type SampleFonts, type SamplePlaces } from './data.ts';
import { blankPdf, invoicePdf, invoicesPdf } from './pdf.ts';
import { invoicePhotoPng } from './photo.ts';
import { receiptPng } from './receipt.ts';
import { samplesManifestSchema, type Sample } from './schema.ts';

const here = dirname(fileURLToPath(import.meta.url));
// The Cyrillic font: DejaVu Sans 2.37 (Latin and Cyrillic in one file), in apps/api/assets/fonts with its LICENSE
// (DejaVu Fonts License, derived from the Bitstream Vera license; free to copy and redistribute). The PDF of an issued
// invoice is drawn with the same files.
const FONT_DIR = resolve(here, '../../assets/fonts');
const FONTS: SampleFonts = { regular: join(FONT_DIR, 'DejaVuSans.ttf'), bold: join(FONT_DIR, 'DejaVuSans-Bold.ttf') };
const DEFAULT_OUT_DIR = resolve(here, '../../fixtures/documents/samples');

// The true values of one document, as samples.json keeps them.
function valuesOf(v: InvoiceSample['values']) {
  return {
    kind: v.kind,
    direction: v.direction,
    number: v.number,
    issueDate: v.issueDate,
    supplier: { name: v.supplier.name, eik: v.supplier.eik, vatNumber: v.supplier.vatNumber, country: v.supplier.country },
    buyer: { name: v.buyer.name, eik: v.buyer.eik, vatNumber: v.buyer.vatNumber },
    currency: v.currency,
    lines: v.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      netCents: l.netCents,
      vatRateBp: l.vatRateBp,
      vatCents: l.vatCents,
    })),
    netCents: v.netCents,
    vatCents: v.vatCents,
    grossCents: v.grossCents,
    expectedFindings: [...v.expectedFindings],
    ...(v.smudged === undefined ? {} : { smudged: [...v.smudged] }),
  };
}

// `places`: where the fields of each document of the file are on its sheet, in the order of the documents; a document
// without one (the cash receipt) has no places, as a scan that gives none.
function manifestEntry(doc: SampleDocument, places: readonly SamplePlaces[]): Sample {
  const placesOf = (at: number) => (places[at] === undefined ? {} : { places: places[at] });
  if (doc.layout === 'blank') return { file: doc.file, readable: false };
  if (doc.layout === 'invoices-bg') return { file: doc.file, readable: true, documents: doc.documents.map((one, at) => ({ pages: [at + 1], ...valuesOf(one.values), ...placesOf(at) })) };
  return { file: doc.file, readable: true, ...valuesOf(doc.values), ...placesOf(0) };
}

async function render(doc: SampleDocument): Promise<{ bytes: Buffer; places: SamplePlaces[] }> {
  switch (doc.layout) {
    case 'invoice-bg':
    case 'invoice-en':
      return invoicePdf(doc, FONTS);
    case 'receipt':
      return { bytes: receiptPng(doc, FONTS), places: [] };
    case 'photo':
      return invoicePhotoPng(doc, FONTS);
    case 'invoices-bg':
      return invoicesPdf(doc, FONTS);
    case 'blank':
      return { bytes: await blankPdf(), places: [] };
  }
}

async function main(): Promise<void> {
  const env = process.env['SAMPLES_OUT_DIR'];
  if (env !== undefined && !isAbsolute(env)) throw new Error(`SAMPLES_OUT_DIR must be an absolute folder: ${env}`);
  const outDir = env ?? DEFAULT_OUT_DIR;
  for (const font of [FONTS.regular, FONTS.bold]) {
    if (!existsSync(font)) throw new Error(`the font is missing: ${font} (DejaVu Sans, apps/api/assets/fonts)`);
  }
  await write(SAMPLES, outDir);
  await write(FUTUREX_SAMPLES, join(outDir, 'futurex'));
}

async function write(docs: readonly SampleDocument[], outDir: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const entries: Sample[] = [];
  for (const doc of docs) {
    const { bytes, places } = await render(doc);
    writeFileSync(join(outDir, doc.file), bytes);
    entries.push(manifestEntry(doc, places));
  }
  const manifest = samplesManifestSchema.parse(entries);
  writeFileSync(join(outDir, 'samples.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`samples:generate: ${docs.length} files and samples.json in ${outDir}`);
}

await main();
