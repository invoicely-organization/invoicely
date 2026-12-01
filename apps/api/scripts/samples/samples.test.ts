// INV-118: the sample documents, their generator and samples.json (К1–К13; К14, what the
// task's branch changed, has no test).
//
// The contract these tests set (the task names the folder, the command and the fields; the names below are decided here):
// - `pnpm --filter @invoicely/api samples:generate` writes the ten files and samples.json into
//   apps/api/fixtures/documents/samples/; with SAMPLES_OUT_DIR=<absolute dir> it writes them there instead (К3).
// - apps/api/scripts/samples/schema.ts exports `samplesManifestSchema`, the zod schema of samples.json (К5).
// - samples.json is an array, one entry per file:
//   { file, readable, kind, direction, number, issueDate (YYYY-MM-DD), supplier: { name, eik, vatNumber, country },
//     buyer: { name, eik, vatNumber }, currency, lines: [{ description, quantity, unitPriceCents, netCents, vatRateBp,
//     vatCents }], netCents, vatCents, grossCents, expectedFindings }
//   An identifier the document does not have is the empty string. nechetim.pdf has `readable: false`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';
import { describe, expect, test } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const apiDir = join(root, 'apps/api');
const SAMPLES_DIR = join(apiDir, 'fixtures/documents/samples'); // "Какво правим"
const GENERATE_TIMEOUT = 180_000;

// The table of "Какво правим": the ten files.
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
] as const;
const PDFS = FILES.filter((f) => f.endsWith('.pdf'));

// Agent notes: the made-up EIKs, with a valid check digit.
const ALLOWED_EIKS = ['999000113', '999000120', '999000214', '999000227', '999000234', '999000241', '999000316', '999000323'];

const FOOTER = 'Примерен документ за тестове. Данните са измислени.'; // К10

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

function hashes(dir: string): Record<string, string> {
  return Object.fromEntries([...FILES, 'samples.json'].map((f) => [f, sha256(join(dir, f))]));
}

type Party = { name: string; eik: string; vatNumber: string; country?: string };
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

// К1: "Когато пусна pnpm --filter @invoicely/api samples:generate, тогава в apps/api/fixtures/documents/samples/ са
// десетте файла от таблицата и samples.json."
test('К1: samples:generate writes the ten files of the table and samples.json', { timeout: GENERATE_TIMEOUT }, () => {
  generate();
  const present = readdirSync(SAMPLES_DIR).sort();
  for (const f of [...FILES, 'samples.json']) expect(present, `${f} is missing`).toContain(f); // К1
  expect(present.filter((f) => !f.startsWith('.')).sort()).toEqual([...FILES, 'samples.json'].sort()); // К1: only these
});

// К2: "Когато пусна командата втори път, тогава файловете са байт по байт същите (git status е чист): датата на
// създаване в PDF-а е твърдо 01.12.2026 и няма случайни стойности."
describe('К2: a second run gives the same bytes', () => {
  test('К2: running samples:generate again changes no byte of any file', { timeout: 2 * GENERATE_TIMEOUT }, () => {
    generate();
    const first = hashes(SAMPLES_DIR);
    generate();
    expect(hashes(SAMPLES_DIR)).toEqual(first); // К2: байт по байт същите
    // К2: `git status` is clean for the committed files of the folder
    const diff = execFileSync('git', ['diff', '--name-only', '--', 'apps/api/fixtures/documents/samples'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(diff.trim()).toBe('');
  });

  test('К2: two runs into two empty folders give the same sha256 for every file (no random values)', { timeout: 2 * GENERATE_TIMEOUT }, () => {
    const a = mkdtempSync(join(tmpdir(), 'inv118-a-'));
    const b = mkdtempSync(join(tmpdir(), 'inv118-b-'));
    try {
      generate(a);
      generate(b);
      const ha = hashes(a);
      const hb = hashes(b);
      for (const f of Object.keys(ha)) expect(hb[f], `${f} differs between two runs`).toBe(ha[f]); // К2
    } finally {
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });

  test.each(PDFS)('К2: the creation date of %s is 01.12.2026', async (file) => {
    const parser = new PDFParse({ data: new Uint8Array(readFileSync(join(SAMPLES_DIR, file))) });
    try {
      const info = (await parser.getInfo()).info as { CreationDate?: unknown } | undefined;
      const created = typeof info?.CreationDate === 'string' ? info.CreationDate : '';
      expect(created.slice(0, 10), `${file} has no fixed CreationDate`).toBe('D:20261201'); // К2: твърдо 01.12.2026
    } finally {
      await parser.destroy();
    }
  });
});

// К3: "Когато тестът в CI направи файловете наново във временна папка, тогава всеки е със същия sha256 като
// записания; иначе тестът пада и казва кой файл се различава."
test('К3: files generated into a temporary folder have the sha256 of the committed ones', { timeout: GENERATE_TIMEOUT }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'inv118-'));
  try {
    generate(tmp);
    const committed = hashes(SAMPLES_DIR);
    const fresh = hashes(tmp);
    const differing = Object.keys(committed).filter((f) => committed[f] !== fresh[f]);
    expect(differing, `these files differ from the committed ones: ${differing.join(', ')}`).toEqual([]); // К3
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

// К4: the text of faktura-telekom.pdf, extracted with pdf-parse.
test('К4: the text of faktura-telekom.pdf has every value of the invoice, in readable Cyrillic', async () => {
  const { text } = await pdfText('faktura-telekom.pdf');
  // К4: the listed strings, as the criterion gives them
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
  // К4: "Кирилицата се чете, не е на квадратчета": no replacement characters or boxes instead of letters
  expect(BOXES.filter((b) => text.includes(b))).toEqual([]);
});

// К5: samples.json: the fields of every file but nechetim.pdf, through the zod schema in apps/api.
describe('К5: samples.json', () => {
  test('К5: samples.json passes the zod schema of apps/api', async () => {
    const mod = (await import('./schema.ts')) as { samplesManifestSchema: { parse: (v: unknown) => unknown } };
    const raw: unknown = JSON.parse(readFileSync(join(SAMPLES_DIR, 'samples.json'), 'utf8'));
    expect(() => mod.samplesManifestSchema.parse(raw)).not.toThrow(); // К5: минава през zod схема в apps/api
  });

  test('К5: samples.json has one entry for each of the ten files', () => {
    expect(manifest().map((s) => s.file).sort()).toEqual([...FILES].sort()); // К1, К5
  });

  test.each(FILES.filter((f) => f !== 'nechetim.pdf'))('К5: %s has every field, totals in integer cents', (file) => {
    const s = sample(file);
    expect(s.readable).toBe(true);
    expect(typeof s.kind).toBe('string');
    expect(['incoming', 'outgoing']).toContain(s.direction);
    expect(typeof s.number).toBe('string');
    expect(s.issueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const k of ['name', 'eik', 'vatNumber', 'country'] as const) expect(typeof s.supplier[k], `supplier.${k}`).toBe('string');
    for (const k of ['name', 'eik', 'vatNumber'] as const) expect(typeof s.buyer[k], `buyer.${k}`).toBe('string');
    expect(s.currency).toBe('EUR'); // "Всички суми са в евро"
    expect(s.lines.length).toBeGreaterThan(0);
    for (const l of s.lines) {
      expect(typeof l.description).toBe('string');
      expect(typeof l.quantity).toBe('number');
      for (const k of ['unitPriceCents', 'netCents', 'vatRateBp', 'vatCents'] as const) expect(Number.isSafeInteger(l[k]), `line ${k}`).toBe(true);
    }
    for (const k of ['netCents', 'vatCents', 'grossCents'] as const) expect(Number.isSafeInteger(s[k]), k).toBe(true);
    expect(Array.isArray(s.expectedFindings)).toBe(true);
  });

  test('К5: faktura-gorivo.pdf: net 14000, VAT 2800, total 16800, two lines', () => {
    const s = sample('faktura-gorivo.pdf');
    expect(s.netCents).toBe(14000); // К5
    expect(s.vatCents).toBe(2800); // К5
    expect(s.grossCents).toBe(16800); // К5
    expect(s.lines).toHaveLength(2); // К5
    // the table: „Дизел“ 80,00 + 16,00; „Бензин“ 60,00 + 12,00
    expect(s.lines.map((l) => [l.description, l.netCents, l.vatRateBp, l.vatCents])).toEqual([
      ['Дизел', 8000, 2000, 1600],
      ['Бензин', 6000, 2000, 1200],
    ]);
    expect(s.number).toBe('0000078901'); // the table
    expect(s.issueDate).toBe('2026-11-20'); // the table: 20.11.2026
    expect(s.supplier).toEqual({ name: 'Гориво Тест ООД', eik: '999000227', vatNumber: 'BG999000227', country: 'BG' }); // the table
  });

  test('К5: faktura-telekom.pdf: the values of the table', () => {
    const s = sample('faktura-telekom.pdf');
    expect(s.kind).toBe('invoice');
    expect(s.direction).toBe('incoming');
    expect(s.number).toBe('0000004512'); // the table
    expect(s.issueDate).toBe('2026-11-24'); // the table: 24.11.2026
    expect(s.supplier).toEqual({ name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: 'BG999000214', country: 'BG' });
    expect(s.buyer).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113' }); // "Какво правим"
    expect(s.lines).toEqual([
      // the table: „Интернет, ноември 2026“: 50,00 + ДДС 10,00; К4: 20%
      { description: 'Интернет, ноември 2026', quantity: 1, unitPriceCents: 5000, netCents: 5000, vatRateBp: 2000, vatCents: 1000 },
    ]);
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([5000, 1000, 6000]); // the table: 50,00 + 10,00 = 60,00
    expect(s.expectedFindings).toEqual([]);
  });

  test('К5: faktura-drug-kupuvach.pdf: 100,00 + 20,00 = 120,00 from Гориво Тест ООД', () => {
    const s = sample('faktura-drug-kupuvach.pdf');
    expect(s.number).toBe('0000078955'); // the table
    expect(s.issueDate).toBe('2026-11-21'); // the table
    expect(s.supplier).toMatchObject({ name: 'Гориво Тест ООД', eik: '999000227', vatNumber: 'BG999000227', country: 'BG' });
    expect(s.buyer).toMatchObject({ name: 'Втора Фирма ООД', eik: '999000120' }); // the table
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([10000, 2000, 12000]); // the table
  });

  test('К5: faktura-bez-dds-nomer.pdf: 200,00 + 40,00 = 240,00 from Услуги Тест ЕООД', () => {
    const s = sample('faktura-bez-dds-nomer.pdf');
    expect(s.number).toBe('0000000077'); // the table
    expect(s.issueDate).toBe('2026-11-25'); // the table
    expect(s.supplier).toMatchObject({ name: 'Услуги Тест ЕООД', eik: '999000316', country: 'BG' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([20000, 4000, 24000]); // the table
  });

  test('К5: faktura-eu.pdf: 180,00 without VAT from Software Test GmbH', () => {
    const s = sample('faktura-eu.pdf');
    expect(s.issueDate).toBe('2026-11-15'); // the table
    expect(s.supplier).toMatchObject({ name: 'Software Test GmbH', vatNumber: 'DE999000111' }); // the table
    expect(s.buyer).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113' });
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([18000, 0, 18000]); // the table: 180,00 без ДДС
  });

  test('К5: kasov-bon.png: receipt of 28.11.2026, net 2327, VAT 466, total 2793', () => {
    const s = sample('kasov-bon.png');
    expect(s.kind).toBe('receipt'); // DOCUMENT_KINDS in packages/shared (INV-104): „Касов бон“
    expect(s.direction).toBe('incoming');
    expect(s.issueDate).toBe('2026-11-28'); // the table
    expect(s.supplier).toMatchObject({ name: 'Магазин Тест ЕООД', eik: '999000241', country: 'BG' }); // the table
    // the table and ADR-003 §7: the printed totals lead; VAT is 4,66, not the 4,65 computed from the total
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([2327, 466, 2793]);
  });

  test('К5: izhodyashta-stara.pdf: 1 000,00 + 200,00 = 1 200,00 to Клиент Тест ООД', () => {
    const s = sample('izhodyashta-stara.pdf');
    expect(s.kind).toBe('invoice');
    expect(s.number).toBe('0000000160'); // the table
    expect(s.issueDate).toBe('2026-11-27'); // the table
    expect(s.supplier).toMatchObject({ name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113', country: 'BG' });
    expect(s.buyer).toMatchObject({ name: 'Клиент Тест ООД', eik: '999000323', vatNumber: 'BG999000323' }); // the table
    expect([s.netCents, s.vatCents, s.grossCents]).toEqual([100000, 20000, 120000]); // the table
  });
});

// К6: faktura-greshen-sbor.pdf: lines 10000 and 20000, printed 31000, 6200, 37200, expectedFindings doc.arithmetic.
test('К6: faktura-greshen-sbor.pdf has lines 10000 and 20000, printed totals 31000/6200/37200 and doc.arithmetic', () => {
  const s = sample('faktura-greshen-sbor.pdf');
  expect(s.lines.map((l) => l.netCents)).toEqual([10000, 20000]); // К6
  expect(s.netCents).toBe(31000); // К6
  expect(s.vatCents).toBe(6200); // К6
  expect(s.grossCents).toBe(37200); // К6
  expect(s.expectedFindings).toEqual(['doc.arithmetic']); // К6
  expect(s.number).toBe('0000000321'); // the table
  expect(s.issueDate).toBe('2026-11-18'); // the table
  expect(s.supplier).toMatchObject({ name: 'Офис Тест ООД', eik: '999000234', vatNumber: 'BG999000234' }); // the table
});

// К7: the other special files.
describe('К7: the special files', () => {
  test('К7: faktura-drug-kupuvach.pdf has buyer EIK 999000120 and doc.wrong-buyer', () => {
    const s = sample('faktura-drug-kupuvach.pdf');
    expect(s.buyer.eik).toBe('999000120'); // К7
    expect(s.expectedFindings).toEqual(['doc.wrong-buyer']); // К7
  });

  test('К7: faktura-bez-dds-nomer.pdf has an empty supplier VAT number and doc.missing-vat-number', () => {
    const s = sample('faktura-bez-dds-nomer.pdf');
    expect(s.supplier.vatNumber).toBe(''); // К7: празен ДДС номер
    expect(s.expectedFindings).toEqual(['doc.missing-vat-number']); // К7
  });

  test('К7: faktura-eu.pdf has country DE, number INV-2026-1187, VAT 0 and no expected findings', () => {
    const s = sample('faktura-eu.pdf');
    expect(s.supplier.country).toBe('DE'); // К7
    expect(s.number).toBe('INV-2026-1187'); // К7
    expect(s.vatCents).toBe(0); // К7
    expect(s.expectedFindings).toEqual([]); // К7: без очаквани находки
  });

  test('К7: izhodyashta-stara.pdf has direction outgoing', () => {
    expect(sample('izhodyashta-stara.pdf').direction).toBe('outgoing'); // К7
  });

  test('К7: nechetim.pdf has readable: false', () => {
    expect(sample('nechetim.pdf').readable).toBe(false); // К7
  });
});

// К8: the copy has the same values and a different sha256.
function withoutFile(s: Sample): Record<string, unknown> {
  return Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'file'));
}

test('К8: faktura-telekom.pdf and faktura-telekom-kopie.pdf: same values in samples.json, different sha256', () => {
  expect(withoutFile(sample('faktura-telekom-kopie.pdf'))).toEqual(withoutFile(sample('faktura-telekom.pdf'))); // К8: стойностите са еднакви
  expect(sha256(join(SAMPLES_DIR, 'faktura-telekom-kopie.pdf'))).not.toBe(sha256(join(SAMPLES_DIR, 'faktura-telekom.pdf'))); // К8
});

test('К8: faktura-telekom-kopie.pdf says „Копие“ and has the same invoice data', async () => {
  const { text } = await pdfText('faktura-telekom-kopie.pdf');
  expect(text).toMatch(/Копие|КОПИЕ/); // "Какво правим": с надпис „Копие“
  for (const s of ['0000004512', '24.11.2026', 'Телеком Тест ЕАД', '60,00']) expect(text).toContain(s);
});

// К9: every invoice of a Bulgarian supplier has the requisites of ЗДДС чл. 114, ал. 1; faktura-bez-dds-nomer.pdf is the
// exception (no supplier VAT number). Each case: the values from the table of "Какво правим".
type Requisites = {
  file: string;
  number: string;
  date: string;
  supplier: [string, string, string];
  buyer: [string, string, string];
  descriptions: string[];
  amounts: RegExp[];
};
const BUYER: [string, string, string] = ['Примерна Фирма ЕООД', '999000113', 'BG999000113']; // "Какво правим"
const BG_INVOICES: Requisites[] = [
  { file: 'faktura-telekom.pdf', number: '0000004512', date: '24.11.2026', supplier: ['Телеком Тест ЕАД', '999000214', 'BG999000214'], buyer: BUYER, descriptions: ['Интернет, ноември 2026'], amounts: [/50,00/, /10,00/, /60,00/] },
  { file: 'faktura-telekom-kopie.pdf', number: '0000004512', date: '24.11.2026', supplier: ['Телеком Тест ЕАД', '999000214', 'BG999000214'], buyer: BUYER, descriptions: ['Интернет, ноември 2026'], amounts: [/50,00/, /10,00/, /60,00/] },
  { file: 'faktura-gorivo.pdf', number: '0000078901', date: '20.11.2026', supplier: ['Гориво Тест ООД', '999000227', 'BG999000227'], buyer: BUYER, descriptions: ['Дизел', 'Бензин'], amounts: [/80,00/, /16,00/, /60,00/, /12,00/, /140,00/, /28,00/, /168,00/] },
  { file: 'faktura-greshen-sbor.pdf', number: '0000000321', date: '18.11.2026', supplier: ['Офис Тест ООД', '999000234', 'BG999000234'], buyer: BUYER, descriptions: [], amounts: [/100,00/, /200,00/, /310,00/, /62,00/, /372,00/] },
  // the table: the buyer „Втора Фирма ООД“ is not VAT registered (seed „Кантора Документи“ of the E2E document: без ДДС)
  { file: 'faktura-drug-kupuvach.pdf', number: '0000078955', date: '21.11.2026', supplier: ['Гориво Тест ООД', '999000227', 'BG999000227'], buyer: ['Втора Фирма ООД', '999000120', ''], descriptions: [], amounts: [/100,00/, /20,00/, /120,00/] },
  { file: 'izhodyashta-stara.pdf', number: '0000000160', date: '27.11.2026', supplier: ['Примерна Фирма ЕООД', '999000113', 'BG999000113'], buyer: ['Клиент Тест ООД', '999000323', 'BG999000323'], descriptions: [], amounts: [/1 ?000,00/, /200,00/, /1 ?200,00/] },
];

describe('К9: the requisites of ЗДДС чл. 114, ал. 1 on every invoice of a Bulgarian supplier', () => {
  test.each(BG_INVOICES)('К9: $file has every requisite', async (inv) => {
    const { text } = await pdfText(inv.file);
    const lower = text.toLowerCase();
    // К9 lists the requisites: наименование, 10-цифрен номер, дата, име, адрес, ЕИК и ДДС номер на двете страни,
    // описание, количество, единична цена, основа, ставка, ДДС, сума за плащане, дата на данъчното събитие.
    expect(text, 'наименование').toMatch(/ФАКТУРА/); // К9
    expect(text, '10-цифрен номер').toContain(inv.number); // К9
    expect(inv.number).toMatch(/^\d{10}$/);
    expect(text, 'дата на издаване').toContain(inv.date); // К9
    for (const v of inv.supplier.filter(Boolean)) expect(text, `доставчик: ${v}`).toContain(v); // К9: име, ЕИК, ДДС номер
    for (const v of inv.buyer.filter(Boolean)) expect(text, `получател: ${v}`).toContain(v); // К9: име, ЕИК, ДДС номер
    // К9: адрес на двете страни; Agent notes: „ул. „Тестова““ with a number
    expect(text.match(/Тестова/g)?.length ?? 0, 'адрес на двете страни').toBeGreaterThanOrEqual(2);
    for (const d of inv.descriptions) expect(text, `описание: ${d}`).toContain(d); // К9
    expect(lower, 'количество').toMatch(/количество|к-во/); // К9
    expect(lower, 'единична цена').toMatch(/цена/); // К9
    expect(text, 'ставка').toContain('20%'); // К9
    expect(lower, 'данъчна основа').toMatch(/основа/); // К9
    expect(lower, 'ДДС').toMatch(/ддс/); // К9
    expect(lower, 'сума за плащане').toMatch(/за плащане/); // К9
    expect(lower, 'дата на данъчното събитие').toMatch(/данъчно(то)? събитие/); // К9
    for (const a of inv.amounts) expect(text, `сума ${a.source}`).toMatch(a);
  });

  test('К9: faktura-bez-dds-nomer.pdf is the exception: the supplier has no VAT number', async () => {
    const { text } = await pdfText('faktura-bez-dds-nomer.pdf');
    for (const v of ['ФАКТУРА', '0000000077', '25.11.2026', 'Услуги Тест ЕООД', '999000316', '200,00', '40,00', '240,00']) expect(text).toContain(v); // the table
    expect(text).not.toContain('BG999000316'); // the table: без ДДС номер
  });

  test('К9: faktura-eu.pdf is in English with the number, date, supplier and „Reverse charge“', async () => {
    const { text } = await pdfText('faktura-eu.pdf');
    for (const v of ['INV-2026-1187', 'Software Test GmbH', 'DE999000111', '180,00', 'Reverse charge', 'Примерна Фирма ЕООД', 'BG999000113']) expect(text).toContain(v); // the table; Agent notes: ЗДДС чл. 114, ал. 4
    expect(text).toMatch(/15\.11\.2026|2026-11-15/); // the table: 15.11.2026
  });
});

// К10: the footer at the bottom of every file but nechetim.pdf.
describe('К10: the footer „Примерен документ за тестове. Данните са измислени.“', () => {
  test.each(PDFS.filter((f) => f !== 'nechetim.pdf'))('К10: %s ends with the footer on its last page', async (file) => {
    const { pages } = await pdfText(file);
    const last = pages[pages.length - 1] ?? '';
    expect(last.endsWith(FOOTER), `the last page of ${file} does not end with the footer`).toBe(true); // К10: най-долу
  });

  test('К10: kasov-bon.png has dark text pixels in its bottom tenth (the wording is checked by the reviewer)', async () => {
    const { loadImage, createCanvas } = await import('@napi-rs/canvas');
    const img = await loadImage(readFileSync(join(SAMPLES_DIR, 'kasov-bon.png')));
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const top = Math.floor(img.height * 0.9);
    const data = ctx.getImageData(0, top, img.width, img.height - top).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128 && (data[i + 1] ?? 255) < 128 && (data[i + 2] ?? 255) < 128) dark++;
    expect(dark).toBeGreaterThan(0); // К10: най-долу пише текстът
  });
});

// К11: every EIK in samples.json is 9 digits with a valid check digit and from the list of the task.
function validEik9(eik: string): boolean {
  // Agent notes: weights 1 to 8, remainder modulo 11; when it is 10, weights 3 to 10; when that is 10 too, the digit is 0
  if (!/^\d{9}$/.test(eik)) return false;
  const d = [...eik].map(Number);
  let r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 1), 0) % 11;
  if (r === 10) r = d.slice(0, 8).reduce((s, x, i) => s + x * (i + 3), 0) % 11;
  if (r === 10) r = 0;
  return r === d[8];
}

test('К11: every EIK in samples.json is 9 digits, has a valid check digit and is in the list of the task', () => {
  const eiks = manifest()
    .flatMap((s) => [s.supplier?.eik, s.buyer?.eik])
    .filter((e): e is string => typeof e === 'string' && e !== '');
  expect(eiks.length).toBeGreaterThanOrEqual(16); // the table: 8 supplier EIKs (not faktura-eu.pdf), 8 buyer EIKs (not kasov-bon.png)
  for (const eik of eiks) {
    expect(eik, `${eik} is not 9 digits`).toMatch(/^\d{9}$/); // К11
    expect(validEik9(eik), `${eik} has a wrong check digit`).toBe(true); // К11
    expect(ALLOWED_EIKS, `${eik} is not in the list of the task`).toContain(eik); // К11, Agent notes
  }
  for (const s of manifest()) {
    for (const p of [s.supplier, s.buyer]) {
      if (p && p.vatNumber?.startsWith('BG')) expect(p.vatNumber).toBe(`BG${p.eik}`); // the table: BG plus the EIK
    }
  }
});

// К12: kasov-bon.png is a PNG at least 800 px wide; nechetim.pdf is a valid PDF with one page and no text.
describe('К12: the receipt image and the blank page', () => {
  test('К12: kasov-bon.png is a PNG at least 800 px wide', () => {
    const buf = readFileSync(join(SAMPLES_DIR, 'kasov-bon.png'));
    expect([...buf.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); // К12: PNG
    expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(buf.readUInt32BE(16)).toBeGreaterThanOrEqual(800); // К12: широк поне 800 px
  });

  test('К12: nechetim.pdf is a valid PDF with one page and no text', async () => {
    const buf = readFileSync(join(SAMPLES_DIR, 'nechetim.pdf'));
    expect(buf.subarray(0, 5).toString('latin1')).toBe('%PDF-'); // К12: валиден PDF
    const { pages, total } = await pdfText('nechetim.pdf');
    expect(total).toBe(1); // К12: една страница
    expect(pages.join('')).toBe(''); // К12: без текст
  });
});

// К13: under 2 MB, the Cyrillic font in apps/api with its free licence, the README.
describe('К13: size, font and README', () => {
  test('К13: the samples folder exists in apps/api', () => {
    expect(existsSync(SAMPLES_DIR)).toBe(true);
  });

  test('К13: the files of the folder are together under 2 MB', () => {
    const total = readdirSync(SAMPLES_DIR).reduce((s, f) => s + statSync(join(SAMPLES_DIR, f)).size, 0);
    expect(total).toBeLessThan(2 * 1024 * 1024); // К13: под 2 MB
    expect(total).toBeGreaterThan(0);
  });

  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) return [];
      const p = join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  }

  test('К13: a Cyrillic font is in apps/api next to its free licence (e.g. SIL OFL)', () => {
    const fonts = walk(apiDir).filter((p) => /\.(ttf|otf)$/i.test(p));
    expect(fonts.length, 'no .ttf or .otf font in apps/api').toBeGreaterThan(0); // К13
    for (const font of fonts) {
      const licences = readdirSync(dirname(font)).filter((f) => /ofl|licen[cs]e/i.test(f));
      expect(licences.length, `no licence next to ${basename(font)}`).toBeGreaterThan(0); // К13: с лиценза си
      const text = licences.map((f) => readFileSync(join(dirname(font), f), 'utf8')).join('\n');
      // К13: свободен, например SIL OFL; also the free DejaVu licence (Bitstream Vera derivative) or Apache 2.0
      expect(text).toMatch(/SIL Open Font License|Apache License|Bitstream Vera Fonts Copyright/);
    }
  });

  test('К13: README says how to run the generator and that the files are not edited by hand', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(readme).toContain('samples:generate'); // К13: как се пуска генераторът
    expect(readme).toContain('apps/api/fixtures/documents/samples');
    expect(readme).toMatch(/не се (редактират|пипат|променят) на ръка/); // К13: файловете не се редактират на ръка
  });
});
