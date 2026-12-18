// The sums, numbers and data of the sample documents and samples.json, and that the generator gives the same bytes.
//
// The contract these tests set:
// - `pnpm --filter @invoicely/api samples:generate` writes the fourteen files and samples.json into
//   apps/api/fixtures/documents/samples/; with SAMPLES_OUT_DIR=<absolute dir> it writes them there instead.
//   The documents of „Фючър Екс“ (futurex.ts) go into its folder `futurex`, with their own samples.json.
// - apps/api/scripts/samples/schema.ts exports `samplesManifestSchema`, the zod schema of samples.json.
// - samples.json is an array, one entry per file:
//   { file, readable, kind, direction, number, issueDate (YYYY-MM-DD), supplier: { name, eik, vatNumber, country,
//     address (as printed, on one line), street, streetNumber, city, postalCode, region (its parts; empty: not printed) },
//     buyer: { name, eik, vatNumber }, currency, lines: [{ description, quantity, unitPriceCents, netCents, vatRateBp,
//     vatCents }], netCents, vatCents, grossCents, expectedFindings }
//   An identifier the document does not have is the empty string. nechetim.pdf has `readable: false`.
//   A file with several documents (dva-dokumenta.pdf) has `documents` instead: the same fields for each, with its `pages`.
//   `smudged` names the fields a document hides on purpose (faktura-razmazan-nomer.png).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';
import { describe, expect, test } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const apiDir = join(root, 'apps/api');
const SAMPLES_DIR = join(apiDir, 'fixtures/documents/samples');
const GENERATE_TIMEOUT = 180_000;

// The fourteen files.
const FILES = [
  'faktura-telekom.pdf',
  'faktura-telekom-kopie.pdf',
  'faktura-gorivo.pdf',
  'faktura-greshen-sbor.pdf',
  'faktura-drug-kupuvach.pdf',
  'faktura-eu.pdf',
  'faktura-bez-dds-nomer.pdf',
  'kasov-bon.png',
  'izhodyashta-stara.pdf',
  'nechetim.pdf',
  'faktura-hotel.pdf',
  'faktura-usd.pdf',
  'faktura-razmazan-nomer.png',
  'dva-dokumenta.pdf',
] as const;
// The file with several documents: its fields are in `documents`.
const SEVERAL = 'dva-dokumenta.pdf';
const PDFS: string[] = FILES.filter((f) => f.endsWith('.pdf'));

// The made-up EIKs, with a valid check digit.
const ALLOWED_EIKS = ['999000113', '999000120', '999000214', '999000227', '999000234', '999000241', '999000316', '999000323', '999000412', '999000420', '999000437'];

const FOOTER = 'Примерен документ за тестове. Данните са измислени.';

function generate(outDir?: string): void {
  const env = { ...process.env };
  if (outDir) env.SAMPLES_OUT_DIR = outDir;
  else delete env.SAMPLES_OUT_DIR;
  execFileSync('pnpm', ['--filter', '@invoicely/api', 'samples:generate'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: GENERATE_TIMEOUT,
  });
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

// The documents of „Фючър Екс“, the company of the seed (futurex.ts), in the folder `futurex`.
const FUTUREX_FILES = [
  'IMG_4812.png',
  'Hotel-Rila-2291.pdf',
  'Cloudbase-INV-2026-1187.pdf',
  'Cloudbase-INV-2026-1043.pdf',
  'IMG_4830.png',
  'Office-Market-0000910034.pdf',
  'Vivatel-12-2026.pdf',
  'Vivatel-11-2026.pdf',
].map((f) => join('futurex', f));

function hashes(dir: string): Record<string, string> {
  return Object.fromEntries([...FILES, 'samples.json', ...FUTUREX_FILES, join('futurex', 'samples.json')].map((f) => [f, sha256(join(dir, f))]));
}

type Party = { name: string; eik: string; vatNumber: string; country?: string; address?: string; street?: string; streetNumber?: string; city?: string; postalCode?: string; region?: string };
type Line = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  netCents: number;
  vatRateBp: number;
  vatCents: number;
};
type Sample = {
  file: string;
  readable: boolean;
  kind: string;
  direction: string;
  number: string;
  issueDate: string;
  supplier: Party;
  buyer: Party;
  currency: string;
  lines: Line[];
  netCents: number;
  vatCents: number;
  grossCents: number;
  expectedFindings: string[];
  smudged?: string[];
  documents?: Array<Sample & { pages: number[] }>;
};

function manifest(dir = SAMPLES_DIR): Sample[] {
  return JSON.parse(readFileSync(join(dir, 'samples.json'), 'utf8')) as Sample[];
}

function sample(file: string): Sample {
  const found = manifest().find((s) => s.file === file);
  if (!found) throw new Error(`samples.json has no entry for ${file}`);
  return found;
}

// One space for every run of whitespace; in JavaScript the class of whitespace also covers the no-break and narrow
// no-break spaces that "1 000,00" may carry.
function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// The replacement character and the boxes a PDF reader shows for a glyph the font lacks.
const BOXES = [0xfffd, 0x25a1, 0x25af, 0x2610].map((c) => String.fromCodePoint(c));

async function pdfText(file: string): Promise<{ text: string; pages: string[]; total: number }> {
  const parser = new PDFParse({ data: new Uint8Array(readFileSync(join(SAMPLES_DIR, file))) });
  try {
    const result = await parser.getText();
    return { text: normalise(result.text), pages: result.pages.map((p) => normalise(p.text)), total: result.total };
  } finally {
    await parser.destroy();
  }
}

// ---------------------------------------------------------------------------------------------------------------

// The generator run again into a temporary folder gives the same bytes; otherwise the test names the files that differ.
test('files generated into a temporary folder have the sha256 of the committed ones', { timeout: GENERATE_TIMEOUT }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'samples-'));
  try {
    generate(tmp);
    const committed = hashes(SAMPLES_DIR);
    const fresh = hashes(tmp);
    const differing = Object.keys(committed).filter((f) => committed[f] !== fresh[f]);
    expect(differing, `these files differ from the committed ones: ${differing.join(', ')}`).toEqual([]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// The parts of the address of a supplier are written by hand next to the line the document prints: each is a piece of
// that line, and the documents print the line as it is. The values the scan is measured against, and the seed takes.
test('the address of each supplier: the line the document prints, and its parts are pieces of that line', async () => {
  const one = [...manifest(), ...manifest(join(SAMPLES_DIR, 'futurex'))].flatMap((s) => (s.readable === false ? [] : (s.documents ?? [s])));
  expect(one.length).toBe(22);
  for (const d of one) {
    const { address = '', street = '', streetNumber = '', city = '', postalCode = '', region = '' } = d.supplier;
    expect(address, d.number).not.toBe('');
    for (const part of [street, streetNumber, city, postalCode, region]) expect(address, `${d.number}: ${part}`).toContain(part);
    expect([street, streetNumber, city].every((part) => part !== ''), d.number).toBe(true);
  }
  expect(sample('faktura-usd.pdf').supplier).toMatchObject({ address: '100 Test Street, Austin, TX 78701, USA', street: 'Test Street', streetNumber: '100', city: 'Austin', postalCode: '78701', region: 'TX' });
  expect((await pdfText('faktura-usd.pdf')).text).toContain('100 Test Street, Austin, TX 78701, USA');
  expect((await pdfText('faktura-telekom.pdf')).text).toContain('гр. София, ул. „Тестова“ 14');
});

// The seed confirms these as expenses of „Фючър Екс“: each names it as the recipient (but the one of the other company)
// and its printed sums add up, by rate too. The sums are worked out by hand, from the prices of the prototype.
test('the documents of „Фючър Екс“: the recipient, and the sums by hand', () => {
  const docs = manifest(join(SAMPLES_DIR, 'futurex'));
  expect(docs.map((d) => d.file)).toEqual(FUTUREX_FILES.map((f) => f.replace(/^futurex./, '')));
  expect(docs.map((d) => [d.file, d.buyer.eik, d.currency, d.netCents, d.vatCents, d.grossCents])).toEqual([
    ['IMG_4812.png', '206123451', 'EUR', 7200, 1440, 8640],
    ['Hotel-Rila-2291.pdf', '206123451', 'EUR', 21500, 2320, 23820],
    ['Cloudbase-INV-2026-1187.pdf', '206123451', 'USD', 24000, 0, 24000],
    ['Cloudbase-INV-2026-1043.pdf', '206123451', 'USD', 24000, 0, 24000],
    ['IMG_4830.png', '206123451', 'EUR', 5100, 1020, 6120],
    ['Office-Market-0000910034.pdf', '205987658', 'EUR', 4000, 800, 4800],
    ['Vivatel-12-2026.pdf', '206123451', 'EUR', 2900, 580, 3480],
    ['Vivatel-11-2026.pdf', '206123451', 'EUR', 3150, 630, 3780],
  ]);
  for (const d of docs) {
    expect(d.lines.reduce((sum, l) => sum + l.netCents, 0), d.file).toBe(d.netCents);
    expect(d.lines.reduce((sum, l) => sum + l.vatCents, 0), d.file).toBe(d.vatCents);
    expect(d.netCents + d.vatCents, d.file).toBe(d.grossCents);
  }
  // The hotel by rate: 180,00 + 16,20 at 9 %, 35,00 + 7,00 at 20 %.
  const hotel = docs.find((d) => d.file === 'Hotel-Rila-2291.pdf');
  expect(hotel?.lines.map((l) => [l.vatRateBp, l.netCents, l.vatCents])).toEqual([[900, 18000, 1620], [2000, 2000, 400], [2000, 1500, 300]]);
});

// The text of faktura-telekom.pdf, read with pdf-parse.
test('the text of faktura-telekom.pdf has every value of the invoice, in readable Cyrillic', async () => {
  const { text } = await pdfText('faktura-telekom.pdf');
  // The strings the invoice shows
  for (const s of [
    'ФАКТУРА',
    '0000004512',
    '24.11.2026',
    'Телеком Тест ЕАД',
    '999000214',
    'BG999000214',
    'Примерна Фирма ЕООД',
    '999000113',
    'Интернет, ноември 2026',
    '50,00',
    '20%',
    '10,00',
    '60,00',
  ]) {
    expect(text, `"${s}" is not in the text`).toContain(s);
  }
  // The Cyrillic is readable: no replacement characters or boxes instead of letters
  expect(BOXES.filter((b) => text.includes(b))).toEqual([]);
});

// samples.json: the fields of every file but nechetim.pdf, through the zod schema in apps/api.
describe('samples.json', () => {
  test('samples.json passes the zod schema of apps/api', async () => {
    const mod = (await import('./schema.ts')) as { samplesManifestSchema: { parse: (v: unknown) => unknown } };
    const raw: unknown = JSON.parse(readFileSync(join(SAMPLES_DIR, 'samples.json'), 'utf8'));
    expect(() => mod.samplesManifestSchema.parse(raw)).not.toThrow(); // минава през zod схема в apps/api
  });

  test('samples.json has one entry for each of the fourteen files', () => {
    expect(manifest().map((s) => s.file).sort()).toEqual([...FILES].sort());
  });

  test.each(FILES.filter((f) => f !== 'nechetim.pdf' && f !== SEVERAL))('%s has every field, totals in integer cents', (file) => {
    const s = sample(file);
    expect(s.readable).toBe(true);
    expect(typeof s.kind).toBe('string');
    expect(['sale', 'expense']).toContain(s.direction);
    expect(typeof s.number).toBe('string');
    expect(s.issueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const k of ['name', 'eik', 'vatNumber', 'country', 'address', 'street', 'streetNumber', 'city', 'postalCode', 'region'] as const) expect(typeof s.supplier[k], `supplier.${k}`).toBe('string');
    for (const k of ['name', 'eik', 'vatNumber'] as const) expect(typeof s.buyer[k], `buyer.${k}`).toBe('string');
    expect(s.currency).toBe(file === 'faktura-usd.pdf' ? 'USD' : 'EUR'); // "Всички суми са в евро", but for the one in dollars
    expect(s.lines.length).toBeGreaterThan(0);
    for (const l of s.lines) {
      expect(typeof l.description).toBe('string');
      expect(typeof l.quantity).toBe('number');
      for (const k of ['unitPriceCents', 'netCents', 'vatRateBp', 'vatCents'] as const) expect(Number.isSafeInteger(l[k]), `line ${k}`).toBe(true);
    }
    for (const k of ['netCents', 'vatCents', 'grossCents'] as const) expect(Number.isSafeInteger(s[k]), k).toBe(true);
    expect(Array.isArray(s.expectedFindings)).toBe(true);
  });

  test('faktura-gorivo.pdf: net 14000, VAT 2800, total 16800, two lines', () => {
    const s = sample('faktura-gorivo.pdf');
    expect(s.netCents).toBe(14000);
    expect(s.vatCents).toBe(2800);
    expect(s.grossCents).toBe(16800);
    expect(s.lines).toHaveLength(2);
    // „Дизел“ 80,00 + 16,00; „Бензин“ 60,00 + 12,00
    expect(s.lines.map((l) => [l.description, l.netCents, l.vatRateBp, l.vatCents])).toEqual([
      ['Дизел', 8000, 2000, 1600],
      ['Бензин', 6000, 2000, 1200],
    ]);
    expect(s.number).toBe('0000078901');
    expect(s.issueDate).toBe('2026-11-20'); // 20.11.2026
    expect(s.supplier).toEqual({ name: 'Гориво Тест ООД', eik: '999000227', vatNumber: 'BG999000227', country: 'BG', address: 'гр. Пловдив, ул. „Тестова“ 27', street: 'ул. „Тестова“', streetNumber: '27', city: 'Пловдив', postalCode: '', region: '' });
  });

  test('faktura-telekom.pdf: the values of the invoice', () => {
    const s = sample('faktura-telekom.pdf');
    expect(s.kind).toBe('invoice');
    expect(s.direction).toBe('expense');
    expect(s.number).toBe('0000004512');
    expect(s.issueDate).toBe('2026-11-24'); // 24.11.2026
    expect(s.supplier).toEqual({ name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: 'BG999000214', country: 'BG', address: 'гр. София, ул. „Тестова“ 14', street: 'ул. „Тестова“', streetNumber: '14', city: 'София', postalCode: '', region: '' });
    expect(s.buyer).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113' });
    expect(s.lines).toEqual([
      // „Интернет, ноември 2026“: 50,00 + ДДС 10,00, 20%
      { description: 'Интернет, ноември 2026', quantity: 1, unitPriceCents: 5000, netCents: 5000, vatRateBp: 2000, vatCents: 1000 },
    ]);
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([5000, 1000, 6000]); // 50,00 + 10,00 = 60,00
    expect(s.expectedFindings).toEqual([]);
  });

  test('faktura-drug-kupuvach.pdf: 100,00 + 20,00 = 120,00 from Гориво Тест ООД', () => {
    const s = sample('faktura-drug-kupuvach.pdf');
    expect(s.number).toBe('0000078955');
    expect(s.issueDate).toBe('2026-11-21');
    expect(s.supplier).toMatchObject({ name: 'Гориво Тест ООД', eik: '999000227', vatNumber: 'BG999000227', country: 'BG' });
    expect(s.buyer).toMatchObject({ name: 'Втора Фирма ООД', eik: '999000120' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([10000, 2000, 12000]);
  });

  test('faktura-bez-dds-nomer.pdf: 200,00 + 40,00 = 240,00 from Услуги Тест ЕООД', () => {
    const s = sample('faktura-bez-dds-nomer.pdf');
    expect(s.number).toBe('0000000077');
    expect(s.issueDate).toBe('2026-11-25');
    expect(s.supplier).toMatchObject({ name: 'Услуги Тест ЕООД', eik: '999000316', country: 'BG' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([20000, 4000, 24000]);
  });

  test('faktura-eu.pdf: 180,00 without VAT from Software Test GmbH', () => {
    const s = sample('faktura-eu.pdf');
    expect(s.issueDate).toBe('2026-11-15');
    expect(s.supplier).toMatchObject({ name: 'Software Test GmbH', vatNumber: 'DE999000111' });
    expect(s.buyer).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([18000, 0, 18000]); // 180,00 без ДДС
  });

  test('kasov-bon.png: receipt of 28.11.2026, net 2327, VAT 466, total 2793', () => {
    const s = sample('kasov-bon.png');
    expect(s.kind).toBe('receipt'); // DOCUMENT_KINDS in packages/shared: „Касов бон“
    expect(s.direction).toBe('expense');
    expect(s.issueDate).toBe('2026-11-28');
    expect(s.supplier).toMatchObject({ name: 'Магазин Тест ЕООД', eik: '999000241', country: 'BG' });
    // the printed totals lead (ADR-0006); VAT is 4,66, not the 4,65 computed from the total
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([2327, 466, 2793]);
  });

  test('izhodyashta-stara.pdf: 1 000,00 + 200,00 = 1 200,00 to Клиент Тест ООД', () => {
    const s = sample('izhodyashta-stara.pdf');
    expect(s.kind).toBe('invoice');
    expect(s.number).toBe('0000000160');
    expect(s.issueDate).toBe('2026-11-27');
    expect(s.supplier).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113', country: 'BG' });
    expect(s.buyer).toMatchObject({ name: 'Клиент Тест ООД', eik: '999000323', vatNumber: 'BG999000323' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([100000, 20000, 120000]);
  });
});

// faktura-greshen-sbor.pdf: lines 10000 and 20000, printed 31000, 6200, 37200, expectedFindings doc.arithmetic.
test('faktura-greshen-sbor.pdf has lines 10000 and 20000, printed totals 31000/6200/37200 and doc.arithmetic', () => {
  const s = sample('faktura-greshen-sbor.pdf');
  expect(s.lines.map((l) => l.netCents)).toEqual([10000, 20000]);
  expect(s.netCents).toBe(31000);
  expect(s.vatCents).toBe(6200);
  expect(s.grossCents).toBe(37200);
  expect(s.expectedFindings).toEqual(['doc.arithmetic']);
  expect(s.number).toBe('0000000321');
  expect(s.issueDate).toBe('2026-11-18');
  expect(s.supplier).toMatchObject({ name: 'Офис Тест ООД', eik: '999000234', vatNumber: 'BG999000234' });
});

// The other special files.
describe('the special files', () => {
  test('faktura-drug-kupuvach.pdf has buyer EIK 999000120 and doc.wrong-buyer', () => {
    const s = sample('faktura-drug-kupuvach.pdf');
    expect(s.buyer.eik).toBe('999000120');
    expect(s.expectedFindings).toEqual(['doc.wrong-buyer']);
  });

  test('faktura-bez-dds-nomer.pdf has an empty supplier VAT number and doc.missing-vat-number', () => {
    const s = sample('faktura-bez-dds-nomer.pdf');
    expect(s.supplier.vatNumber).toBe(''); // празен ДДС номер
    expect(s.expectedFindings).toEqual(['doc.missing-vat-number']);
  });

  test('faktura-eu.pdf has country DE, number INV-2026-1187, VAT 0 and no expected findings', () => {
    const s = sample('faktura-eu.pdf');
    expect(s.supplier.country).toBe('DE');
    expect(s.number).toBe('INV-2026-1187');
    expect(s.vatCents).toBe(0);
    expect(s.expectedFindings).toEqual([]); // без очаквани находки
  });

  test('izhodyashta-stara.pdf has direction sale', () => {
    expect(sample('izhodyashta-stara.pdf').direction).toBe('sale');
  });

  test('nechetim.pdf has readable: false', () => {
    expect(sample('nechetim.pdf').readable).toBe(false);
  });
});

// The copy has the same values and a different sha256.
function withoutFile(s: Sample): Record<string, unknown> {
  return Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'file'));
}

test('faktura-telekom.pdf and faktura-telekom-kopie.pdf: same values in samples.json, different sha256', () => {
  expect(withoutFile(sample('faktura-telekom-kopie.pdf'))).toEqual(withoutFile(sample('faktura-telekom.pdf'))); // стойностите са еднакви
  expect(sha256(join(SAMPLES_DIR, 'faktura-telekom-kopie.pdf'))).not.toBe(sha256(join(SAMPLES_DIR, 'faktura-telekom.pdf')));
});

test('faktura-telekom-kopie.pdf says „Копие“ and has the same invoice data', async () => {
  const { text } = await pdfText('faktura-telekom-kopie.pdf');
  expect(text).toMatch(/Копие|КОПИЕ/); // с надпис „Копие“
  for (const s of ['0000004512', '24.11.2026', 'Телеком Тест ЕАД', '60,00']) expect(text).toContain(s);
});

// Every invoice of a Bulgarian supplier has the requisites of ЗДДС чл. 114, ал. 1; faktura-bez-dds-nomer.pdf is the
// exception (no supplier VAT number). Each case: the values of data.ts.
type Requisites = {
  file: string;
  number: string;
  date: string;
  supplier: [string, string, string];
  buyer: [string, string, string];
  descriptions: string[];
  amounts: RegExp[];
};
const BUYER: [string, string, string] = ['Примерна Фирма ЕООД', '999000113', 'BG999000113'];
const BG_INVOICES: Requisites[] = [
  { file: 'faktura-telekom.pdf', number: '0000004512', date: '24.11.2026', supplier: ['Телеком Тест ЕАД', '999000214', 'BG999000214'], buyer: BUYER, descriptions: ['Интернет, ноември 2026'], amounts: [/50,00/, /10,00/, /60,00/] },
  { file: 'faktura-telekom-kopie.pdf', number: '0000004512', date: '24.11.2026', supplier: ['Телеком Тест ЕАД', '999000214', 'BG999000214'], buyer: BUYER, descriptions: ['Интернет, ноември 2026'], amounts: [/50,00/, /10,00/, /60,00/] },
  { file: 'faktura-gorivo.pdf', number: '0000078901', date: '20.11.2026', supplier: ['Гориво Тест ООД', '999000227', 'BG999000227'], buyer: BUYER, descriptions: ['Дизел', 'Бензин'], amounts: [/80,00/, /16,00/, /60,00/, /12,00/, /140,00/, /28,00/, /168,00/] },
  { file: 'faktura-greshen-sbor.pdf', number: '0000000321', date: '18.11.2026', supplier: ['Офис Тест ООД', '999000234', 'BG999000234'], buyer: BUYER, descriptions: [], amounts: [/100,00/, /200,00/, /310,00/, /62,00/, /372,00/] },
  // the buyer „Втора Фирма ООД“ is not VAT registered
  { file: 'faktura-drug-kupuvach.pdf', number: '0000078955', date: '21.11.2026', supplier: ['Гориво Тест ООД', '999000227', 'BG999000227'], buyer: ['Втора Фирма ООД', '999000120', ''], descriptions: [], amounts: [/100,00/, /20,00/, /120,00/] },
  { file: 'izhodyashta-stara.pdf', number: '0000000160', date: '27.11.2026', supplier: ['Примерна Фирма ЕООД', '999000113', 'BG999000113'], buyer: ['Клиент Тест ООД', '999000323', 'BG999000323'], descriptions: [], amounts: [/1 ?000,00/, /200,00/, /1 ?200,00/] },
];

describe('the requisites of ЗДДС чл. 114, ал. 1 on every invoice of a Bulgarian supplier', () => {
  test.each(BG_INVOICES)('$file has every requisite', async (inv) => {
    const { text } = await pdfText(inv.file);
    const lower = text.toLowerCase();
    // The requisites: наименование, 10-цифрен номер, дата, име, адрес, ЕИК и ДДС номер на двете страни,
    // описание, количество, единична цена, основа, ставка, ДДС, сума за плащане, дата на данъчното събитие.
    expect(text, 'наименование').toMatch(/ФАКТУРА/);
    expect(text, '10-цифрен номер').toContain(inv.number);
    expect(inv.number).toMatch(/^\d{10}$/);
    expect(text, 'дата на издаване').toContain(inv.date);
    for (const v of inv.supplier.filter(Boolean)) expect(text, `доставчик: ${v}`).toContain(v); // име, ЕИК, ДДС номер
    for (const v of inv.buyer.filter(Boolean)) expect(text, `получател: ${v}`).toContain(v); // име, ЕИК, ДДС номер
    // Адрес на двете страни: „ул. „Тестова““ with a number
    expect(text.match(/Тестова/g)?.length ?? 0, 'адрес на двете страни').toBeGreaterThanOrEqual(2);
    for (const d of inv.descriptions) expect(text, `описание: ${d}`).toContain(d);
    expect(lower, 'количество').toMatch(/количество|к-во/);
    expect(lower, 'единична цена').toMatch(/цена/);
    expect(text, 'ставка').toContain('20%');
    expect(lower, 'данъчна основа').toMatch(/основа/);
    expect(lower, 'ДДС').toMatch(/ддс/);
    expect(lower, 'сума за плащане').toMatch(/за плащане/);
    expect(lower, 'дата на данъчното събитие').toMatch(/данъчно(то)? събитие/);
    for (const a of inv.amounts) expect(text, `сума ${a.source}`).toMatch(a);
  });

  test('faktura-bez-dds-nomer.pdf is the exception: the supplier has no VAT number', async () => {
    const { text } = await pdfText('faktura-bez-dds-nomer.pdf');
    for (const v of ['ФАКТУРА', '0000000077', '25.11.2026', 'Услуги Тест ЕООД', '999000316', '200,00', '40,00', '240,00']) expect(text).toContain(v);
    expect(text).not.toContain('BG999000316'); // без ДДС номер
  });

  test('faktura-eu.pdf is in English with the number, date, supplier and „Reverse charge“', async () => {
    const { text } = await pdfText('faktura-eu.pdf');
    for (const v of ['INV-2026-1187', 'Software Test GmbH', 'DE999000111', '180,00', 'Reverse charge', 'Примерна Фирма ЕООД', 'BG999000113']) expect(text).toContain(v); // ЗДДС чл. 114, ал. 4
    expect(text).toMatch(/15\.11\.2026|2026-11-15/); // 15.11.2026
  });
});

// The footer at the bottom of every file but nechetim.pdf.
describe('the footer „Примерен документ за тестове. Данните са измислени.“', () => {
  test.each(PDFS.filter((f) => f !== 'nechetim.pdf'))('%s ends with the footer on its last page', async (file) => {
    const { pages } = await pdfText(file);
    const last = pages[pages.length - 1] ?? '';
    expect(last.endsWith(FOOTER), `the last page of ${file} does not end with the footer`).toBe(true); // най-долу
  });

  test('kasov-bon.png has dark text pixels in its bottom tenth (the wording is checked by eye)', async () => {
    const { loadImage, createCanvas } = await import('@napi-rs/canvas');
    const img = await loadImage(readFileSync(join(SAMPLES_DIR, 'kasov-bon.png')));
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const top = Math.floor(img.height * 0.9);
    const data = ctx.getImageData(0, top, img.width, img.height - top).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128 && (data[i + 1] ?? 255) < 128 && (data[i + 2] ?? 255) < 128) dark++;
    expect(dark).toBeGreaterThan(0); // най-долу пише текстът
  });
});

// Every EIK in samples.json is 9 digits with a valid check digit and from the list of made-up EIKs.
function validEik9(eik: string): boolean {
  // Weights 1 to 8, remainder modulo 11; when it is 10, weights 3 to 10; when that is 10 too, the digit is 0
  if (!/^\d{9}$/.test(eik)) return false;
  const d = [...eik].map(Number);
  let r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 1), 0) % 11;
  if (r === 10) r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 3), 0) % 11;
  if (r === 10) r = 0;
  return r === d[8];
}

test('every EIK in samples.json is 9 digits, has a valid check digit and is in the list of made-up EIKs', () => {
  const documents = manifest().flatMap((s) => s.documents ?? [s]);
  const eiks = documents
    .flatMap((s) => [s.supplier?.eik, s.buyer?.eik])
    .filter((e): e is string => typeof e === 'string' && e !== '');
  expect(eiks.length).toBeGreaterThanOrEqual(16); // 8 supplier EIKs (not faktura-eu.pdf), 8 buyer EIKs (not kasov-bon.png)
  for (const eik of eiks) {
    expect(eik, `${eik} is not 9 digits`).toMatch(/^\d{9}$/);
    expect(validEik9(eik), `${eik} has a wrong check digit`).toBe(true);
    expect(ALLOWED_EIKS, `${eik} is not in the list of made-up EIKs`).toContain(eik);
  }
  for (const s of documents) {
    for (const p of [s.supplier, s.buyer]) {
      if (p && p.vatNumber?.startsWith('BG')) expect(p.vatNumber).toBe(`BG${p.eik}`); // BG plus the EIK
    }
  }
});

// The samples the scan of an expense is measured on: two rates, another currency, a smudged number, two documents in
// one file.
describe('the samples of the scan', () => {
  test('faktura-hotel.pdf: two rates, 180,00 + 16,20 at 9% and 35,00 + 7,00 at 20% are 238,20, each printed by its rate', async () => {
    const s = sample('faktura-hotel.pdf');
    expect(s.lines.map((l) => [l.vatRateBp, l.netCents, l.vatCents])).toEqual([[900, 18000, 1620], [2000, 3500, 700]]);
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([21500, 2320, 23820]);
    const { text } = await pdfText('faktura-hotel.pdf');
    for (const printed of ['Данъчна основа 9%: 180,00', 'ДДС 9%: 16,20', 'Данъчна основа 20%: 35,00', 'ДДС 20%: 7,00', 'Сума за плащане: 238,20 EUR']) {
      expect(text, `"${printed}" is not in the text`).toContain(printed);
    }
  });

  test('faktura-usd.pdf: 240,00 USD without VAT from a supplier in the USA, with „Reverse charge“', async () => {
    const s = sample('faktura-usd.pdf');
    expect([s.currency, s.supplier.country, s.supplier.eik, s.supplier.vatNumber, s.netCents, s.vatCents, s.grossCents]).toEqual(['USD', 'US', '', '', 24000, 0, 24000]);
    const { text } = await pdfText('faktura-usd.pdf');
    for (const printed of ['CT-2026-00417', 'Cloud Test Inc.', '240,00 USD', 'All amounts in US dollars (USD).', 'Reverse charge']) {
      expect(text, `"${printed}" is not in the text`).toContain(printed);
    }
    expect(text).not.toContain('EUR');
  });

  test('faktura-razmazan-nomer.png: the true number is 0000002318 and it is marked as smudged (the smudge is checked by eye)', () => {
    const s = sample('faktura-razmazan-nomer.png');
    expect([s.number, s.smudged, s.grossCents]).toEqual(['0000002318', ['number'], 6000]);
    // No other sample hides a field.
    expect(manifest().flatMap((one) => one.documents ?? [one]).filter((one) => one.smudged !== undefined)).toHaveLength(1);
  });

  test('dva-dokumenta.pdf: two invoices of two suppliers, a page each, each with its own number and sums', async () => {
    const s = sample(SEVERAL);
    expect(s.documents?.map((d) => [d.pages, d.number, d.supplier.name, d.grossCents])).toEqual([
      [[1], '0000000345', 'Офис Тест ООД', 6000],
      [[2], '0000061207', 'Куриер Тест ООД', 4800],
    ]);
    const { pages, total } = await pdfText(SEVERAL);
    expect(total).toBe(2);
    expect(pages[0]).toContain('0000000345');
    expect(pages[0]).not.toContain('0000061207');
    expect(pages[1]).toContain('0000061207');
    for (const page of pages) expect(page.endsWith(FOOTER)).toBe(true);
  });
});
