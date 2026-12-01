// `pnpm --filter @invoicely/api samples:generate` (INV-118): writes the ten made-up sample documents and samples.json
// into apps/api/fixtures/documents/samples/, or into SAMPLES_OUT_DIR (an absolute folder) when it is set. A development
// script, not part of the api process. The output is the same byte for byte on every run (К2, К3): fixed dates, no
// random values. The files are never edited by hand; change data.ts and run the command again.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLES, type SampleDocument, type SampleFonts } from './data.ts';
import { blankPdf, invoicePdf } from './pdf.ts';
import { receiptPng } from './receipt.ts';
import { samplesManifestSchema, type Sample } from './schema.ts';

const here = dirname(fileURLToPath(import.meta.url));
// The Cyrillic font: DejaVu Sans from the npm package dejavu-fonts-ttf (a devDependency of apps/api; DejaVu Fonts
// License, derived from the Bitstream Vera license), latin and Cyrillic in one file.
const FONT_DIR = join(dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const FONTS: SampleFonts = { regular: join(FONT_DIR, 'DejaVuSans.ttf'), bold: join(FONT_DIR, 'DejaVuSans-Bold.ttf') };
const DEFAULT_OUT_DIR = resolve(here, '../../fixtures/documents/samples');

function manifestEntry(doc: SampleDocument): Sample {
  if (doc.layout === 'blank') return { file: doc.file, readable: false };
  const v = doc.values;
  return {
    file: doc.file,
    readable: true,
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
  };
}

async function render(doc: SampleDocument): Promise<Buffer> {
  switch (doc.layout) {
    case 'invoice-bg':
    case 'invoice-en':
      return invoicePdf(doc, FONTS);
    case 'receipt':
      return receiptPng(doc, FONTS);
    case 'blank':
      return blankPdf();
  }
}

async function main(): Promise<void> {
  const env = process.env['SAMPLES_OUT_DIR'];
  if (env !== undefined && !isAbsolute(env)) throw new Error(`SAMPLES_OUT_DIR must be an absolute folder: ${env}`);
  const outDir = env ?? DEFAULT_OUT_DIR;
  for (const font of [FONTS.regular, FONTS.bold]) {
    if (!existsSync(font)) throw new Error(`the font is missing: ${font} (run pnpm install; package dejavu-fonts-ttf)`);
  }
  mkdirSync(outDir, { recursive: true });

  const manifest = samplesManifestSchema.parse(SAMPLES.map(manifestEntry));
  for (const doc of SAMPLES) writeFileSync(join(outDir, doc.file), await render(doc));
  writeFileSync(join(outDir, 'samples.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`samples:generate: ${SAMPLES.length} files and samples.json in ${outDir}`);
}

await main();
