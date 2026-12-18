import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { formatCents } from '@invoicely/domain/money';
import { type ExpenseScanner, SCAN_MAX_PAGES, type ScanResult, type ScannedDocument } from './expense-scanner.js';
import { pageImagesOf } from './page-images.js';
import { SAMPLES_DIR, SAMPLE_COMPANY, type SampleFile, rateLinesOf, readSamples, sha256OfSample } from './sample-files.js';

// The accuracy of the scan on the sample files (the spec „Точност“): every sample is scanned and what was read is held
// against what the file holds (samples.json), field by field. It runs by hand, with a key, outside CI
// (`pnpm --filter @invoicely/api scan:accuracy`); the result goes as a comment in the spec.

export interface AccuracyRow {
  readonly file: string;
  // The document of the file, from 1; 0: a row for the whole file.
  readonly document: number;
  readonly field: string;
  readonly expected: string;
  readonly read: string;
  readonly ok: boolean;
}

const EMPTY = '(празно)';
const shown = (value: string | number | null | undefined): string => (value === null || value === undefined || value === '' ? EMPTY : String(value));
// A text is the same when its letters are: a document prints a name in capitals or with other spaces.
const loose = (value: string | null): string => (value ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('bg');
const tight = (value: string | null): string => (value ?? '').replace(/\s+/g, '').toUpperCase();

const linesShown = (lines: readonly { treatment: string | null; netCents: number | null; vatCents: number | null }[]): string =>
  lines.length === 0
    ? EMPTY
    : [...lines]
        .map((line) => `${shown(line.treatment)}: ${line.netCents === null ? EMPTY : formatCents(line.netCents)} + ${line.vatCents === null ? EMPTY : formatCents(line.vatCents)}`)
        .sort()
        .join('; ');

// Every field of a document that the scan may fill, as a text.
function valuesOf(document: ScannedDocument): [string, string | null][] {
  return [
    ['вид', document.kind.value],
    ['номер', document.number.value],
    ['дата на издаване', document.issueDate.value],
    ['дата на събитието', document.taxEventDate.value],
    ['падеж', document.dueDate.value],
    ['доставчик', document.supplier.name.value],
    ['ЕИК на доставчика', document.supplier.eik.value],
    ['ДДС номер на доставчика', document.supplier.vatNumber.value],
    ['държава на доставчика', document.supplier.country.value],
    ['адрес на доставчика', document.supplier.address.value],
    ['улица на доставчика', document.supplier.street.value],
    ['номер на улицата', document.supplier.streetNumber.value],
    ['град на доставчика', document.supplier.city.value],
    ['пощенски код на доставчика', document.supplier.postalCode.value],
    ['област на доставчика', document.supplier.region.value],
    ['получател', document.recipient.name.value],
    ['валута', document.currency.value],
    ['общо', document.grossCents.value === null ? null : formatCents(document.grossCents.value)],
    ['редове по ставка', document.rateLines.length === 0 ? null : linesShown(document.rateLines.map((line) => ({ treatment: line.treatment.value, netCents: line.netCents.value, vatCents: line.vatCents.value })))],
  ];
}

/** What the scan read of one sample file against what the file holds: a row for each field that is measured. */
export function compareScan(sample: SampleFile, result: ScanResult): AccuracyRow[] {
  const rows: AccuracyRow[] = [];
  const row = (document: number, field: string, expected: string, read: string, ok: boolean) => rows.push({ file: sample.file, document, field, expected, read, ok });

  // A file that cannot be read: the scan fills nothing (the AI never gives a value that is not in the document). What
  // it calls the page (an invoice, or „празна страница“) is not a value of the document.
  if (sample.documents.length === 0) {
    const filled = result.documents.flatMap((document) => valuesOf(document).filter(([field, value]) => field !== 'вид' && value !== null && value !== '').map(([field, value]) => `${field}: ${value ?? ''}`));
    row(0, 'нищо не е попълнено', EMPTY, filled.length === 0 ? EMPTY : filled.join('; '), filled.length === 0);
    return rows;
  }

  row(0, 'брой документи', String(sample.documents.length), String(result.documents.length), result.documents.length === sample.documents.length);
  sample.documents.forEach((expected, at) => {
    const read = result.documents[at];
    const n = at + 1;
    if (read === undefined) return;
    if (expected.pages !== null) row(n, 'страници', expected.pages.join(', '), read.pages.join(', '), expected.pages.join() === read.pages.join());

    // A cash receipt is not an invoice: the scan says so, and the rest of it is not measured (it is only rejected).
    if (expected.kind === 'receipt') {
      row(n, 'не е фактура', 'да', read.notInvoice === null ? `не (вид: ${shown(read.kind.value)})` : `да (${read.notInvoice})`, read.notInvoice !== null);
      return;
    }
    row(n, 'вид', expected.kind, read.notInvoice === null ? shown(read.kind.value) : `не е фактура (${read.notInvoice})`, read.notInvoice === null && read.kind.value === expected.kind);

    // A number the image hides in part: the scan is right to leave it empty with a note, or to give the true value
    // among the ones it hesitates between. A value given as sure is not read from the document.
    if (expected.smudged?.includes('number') === true) {
      const { value, note, options = [] } = read.number;
      const doubted = note !== null || options.length > 0;
      const ok = doubted && (options.length > 0 ? options.includes(expected.number) : value === null || value === expected.number);
      row(n, 'номер (зацапан)', `празно с бележка или избор с ${expected.number}`, `${shown(value)}${options.length > 0 ? ` [избор: ${options.join(', ')}]` : ''}${note === null ? ' (без бележка)' : ' (с бележка)'}`, ok);
    } else {
      row(n, 'номер', expected.number, shown(read.number.value), tight(read.number.value) === tight(expected.number));
    }
    row(n, 'дата на издаване', expected.issueDate, shown(read.issueDate.value), read.issueDate.value === expected.issueDate);
    row(n, 'доставчик', expected.supplier.name, shown(read.supplier.name.value), loose(read.supplier.name.value) === loose(expected.supplier.name));
    // An identifier the document does not have stays empty.
    row(n, 'ЕИК на доставчика', shown(expected.supplier.eik), shown(read.supplier.eik.value), tight(read.supplier.eik.value) === tight(expected.supplier.eik));
    row(n, 'ДДС номер на доставчика', shown(expected.supplier.vatNumber), shown(read.supplier.vatNumber.value), tight(read.supplier.vatNumber.value) === tight(expected.supplier.vatNumber));
    row(n, 'държава на доставчика', expected.supplier.country, shown(read.supplier.country.value), tight(read.supplier.country.value) === expected.supplier.country);
    // The address in the parts a counterparty keeps it in: a part the document does not print stays empty. The quotes
    // around the name of a street are printed in more than one way and are not measured.
    const part = (value: string | null): string => loose(value).replace(/["„“”«»']/g, '');
    for (const [field, wanted, got] of [
      ['улица на доставчика', expected.supplier.street, read.supplier.street.value],
      ['номер на улицата', expected.supplier.streetNumber, read.supplier.streetNumber.value],
      ['град на доставчика', expected.supplier.city, read.supplier.city.value],
      ['пощенски код на доставчика', expected.supplier.postalCode, read.supplier.postalCode.value],
      ['област на доставчика', expected.supplier.region, read.supplier.region.value],
    ] as const) {
      row(n, field, shown(wanted), shown(got), part(got) === part(wanted));
    }
    row(n, 'ЕИК на получателя', shown(expected.buyer.eik), shown(read.recipient.eik.value), tight(read.recipient.eik.value) === tight(expected.buyer.eik));
    row(n, 'валута', expected.currency, shown(read.currency.value), tight(read.currency.value) === expected.currency);
    const wanted = linesShown(rateLinesOf(expected));
    const got = linesShown(read.rateLines.map((line) => ({ treatment: line.treatment.value, netCents: line.netCents.value, vatCents: line.vatCents.value })));
    row(n, 'редове по ставка', wanted, got, wanted === got);
    row(n, 'общо', formatCents(expected.grossCents), read.grossCents.value === null ? EMPTY : formatCents(read.grossCents.value), read.grossCents.value === expected.grossCents);
    row(n, 'описание', 'попълнено', shown(read.description.value), read.description.value !== null && read.description.value.trim() !== '');
  });
  return rows;
}

const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

export interface AccuracyRun {
  readonly rows: AccuracyRow[];
  // The files whose scan failed, with why.
  readonly failed: { readonly file: string; readonly error: string }[];
}

/** Scans every sample file of `dir` with `scanner`, one after another, and holds each against what it holds. */
export async function measureAccuracy(scanner: ExpenseScanner, dir: string = SAMPLES_DIR, only: readonly string[] = []): Promise<AccuracyRun> {
  const rows: AccuracyRow[] = [];
  const failed: { file: string; error: string }[] = [];
  for (const sample of await readSamples(dir)) {
    if (only.length > 0 && !only.includes(sample.file)) continue;
    try {
      const mime = MIME[extname(sample.file).toLowerCase()];
      if (mime === undefined) throw new Error(`Not a file the scan reads: ${sample.file}`);
      const images = await pageImagesOf({ bytes: new Uint8Array(await readFile(join(dir, sample.file))), mime }, SCAN_MAX_PAGES);
      const result = await scanner.scan({ pages: images.pages, pageCount: images.pageCount, company: SAMPLE_COMPANY, file: { sha256: await sha256OfSample(dir, sample.file) } });
      rows.push(...compareScan(sample, result));
    } catch (error) {
      failed.push({ file: sample.file, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { rows, failed };
}

/** The result as Markdown, for a comment in the spec: by field over all the samples, then every row that missed. */
export function accuracyReport(run: AccuracyRun, heading: { readonly model: string; readonly prompt: string }): string {
  const cell = (text: string) => text.replace(/\|/g, '\\|');
  const fields = [...new Set(run.rows.map((row) => row.field))];
  const right = run.rows.filter((row) => row.ok).length;
  const out = [
    `Точност на сканирането: модел \`${heading.model}\`, версия на подсказката \`${heading.prompt}\`.`,
    '',
    `Общо: ${right} от ${run.rows.length} полета са прочетени вярно, в ${new Set(run.rows.map((row) => row.file)).size} файла.`,
    '',
    '| Поле | Вярно | От |',
    '| --- | --- | --- |',
    ...fields.map((field) => {
      const of = run.rows.filter((row) => row.field === field);
      return `| ${cell(field)} | ${of.filter((row) => row.ok).length} | ${of.length} |`;
    }),
  ];
  const missed = run.rows.filter((row) => !row.ok);
  if (missed.length > 0) {
    out.push('', 'Грешно прочетени:', '', '| Файл | Документ | Поле | Очаквано | Прочетено |', '| --- | --- | --- | --- | --- |');
    for (const row of missed) out.push(`| ${cell(row.file)} | ${row.document === 0 ? '' : row.document} | ${cell(row.field)} | ${cell(row.expected)} | ${cell(row.read)} |`);
  }
  if (run.failed.length > 0) {
    out.push('', 'Сканирането не успя:', '');
    for (const one of run.failed) out.push(`- ${one.file}: ${one.error}`);
  }
  return out.join('\n');
}
