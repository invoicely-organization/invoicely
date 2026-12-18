// The command for the accuracy of the scan, proven without Claude: against a fake of the Messages API that answers
// for every sample file what the file holds, with two answers wrong on purpose. The real model is asked only by hand
// (`pnpm --filter @invoicely/api scan:accuracy`, with a key), never here.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatCents } from '@invoicely/domain/money';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { ClaudeScanner } from './claude-scanner.ts';
import { type FakeMessagesApi, startFakeMessagesApi } from './messages-api.fake.ts';
import { FUTUREX_SAMPLES_DIR, SAMPLES_DIR, SAMPLE_COMPANY, type SampleFile, rateLinesOf, readSamples } from './sample-files.ts';
import { SamplesScanner } from './samples-scanner.ts';
import { accuracyReport, compareScan, measureAccuracy } from './scan-accuracy.ts';
import { WIRE_TREATMENTS } from './scan-wire.ts';

const blank = { value: '', page: 0, x: 0, y: 0, width: 0, height: 0, note: '', options: [] as string[] };
const said = (value: string) => ({ ...blank, value });
const wireName = (code: string): string => Object.entries(WIRE_TREATMENTS).find(([, one]) => one === code)?.[0] ?? 'no_vat';

// What a model that reads a sample well answers, in the shape of the JSON schema.
function answerOf(sample: SampleFile, pageCount: number) {
  const all = Array.from({ length: pageCount }, (_, at) => at + 1);
  const unread = {
    pages: all, document_type: 'invoice', document_type_name: '', number: blank, issue_date: blank, tax_event_date: blank, due_date: blank, supplier_name: blank,
    supplier_eik: blank, supplier_vat_number: blank, supplier_country: blank, supplier_address: blank, supplier_street: blank, supplier_street_number: blank, supplier_city: blank, supplier_postal_code: blank,
    supplier_region: blank, supplier_iban: blank, recipient_name: blank, recipient_eik: blank,
    recipient_vat_number: blank, currency: blank, total: blank, corrected_invoice_number: blank, corrected_invoice_date: blank, description: blank, vat_lines: [] as unknown[], note: '',
  };
  if (sample.documents.length === 0) return { documents: [{ ...unread, document_type: 'other', document_type_name: 'празна страница' }] };
  return {
    documents: sample.documents.map((document) => ({
      ...unread,
      pages: document.pages ?? all,
      document_type: document.kind === 'receipt' ? 'other' : document.kind,
      document_type_name: document.kind === 'receipt' ? 'касова бележка' : '',
      number: document.smudged === undefined ? said(document.number) : { ...blank, note: 'Една цифра е зацапана.', options: [document.number, '0000002378'] },
      issue_date: said(document.issueDate),
      tax_event_date: said(document.issueDate),
      // A name in capitals, as a document may print it, is the same name.
      supplier_name: said(document.supplier.name.toLocaleUpperCase('bg')),
      supplier_eik: said(document.supplier.eik),
      supplier_vat_number: said(document.supplier.vatNumber),
      supplier_country: said(document.supplier.country),
      supplier_address: said(document.supplier.address),
      // The street without the quotes around its name, as another document prints it: the same street.
      supplier_street: said(document.supplier.street.replace(/[„“]/g, '')),
      supplier_street_number: said(document.supplier.streetNumber),
      supplier_city: said(document.supplier.city),
      supplier_postal_code: said(document.supplier.postalCode),
      supplier_region: said(document.supplier.region),
      recipient_name: said(document.buyer.name),
      recipient_eik: said(document.buyer.eik),
      recipient_vat_number: said(document.buyer.vatNumber),
      currency: said(document.currency),
      // The sums as a document prints them: with a comma.
      total: said(formatCents(document.grossCents)),
      description: said(document.lines[0]?.description ?? ''),
      vat_lines: rateLinesOf(document).map((line) => ({ treatment: wireName(line.treatment), base: said(formatCents(line.netCents)), vat: said(formatCents(line.vatCents)) })),
    })),
  };
}

describe('the accuracy of the scan on the sample files', () => {
  let samples: SampleFile[];
  let fake: FakeMessagesApi;
  // What the fake answers wrong, by the file.
  const wrong = new Map<string, (answer: ReturnType<typeof answerOf>) => void>();
  let asked = 0;

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    samples = await readSamples();
    fake = await startFakeMessagesApi((body) => {
      // The files are scanned one after another, in the order of samples.json.
      const sample = samples[asked];
      asked += 1;
      if (sample === undefined) throw new Error('More requests than sample files');
      const [message] = body['messages'] as { content: { type: string }[] }[];
      const answer = answerOf(sample, message?.content.filter((block) => block.type === 'image').length ?? 0);
      wrong.get(sample.file)?.(answer);
      return { json: answer };
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await fake.close();
  });

  test('fourteen sample files, each known by its bytes; the scanner of local work answers what each holds, so nothing misses', async () => {
    expect(samples).toHaveLength(14);
    const run = await measureAccuracy(new SamplesScanner());
    expect(run.failed).toEqual([]);
    expect(run.rows.filter((row) => !row.ok)).toEqual([]);
    // Every file is measured: the receipt by „не е фактура“, the empty page by „нищо не е попълнено“, the two
    // documents of one file each by its fields.
    expect(new Set(run.rows.map((row) => row.file)).size).toBe(14);
    expect(run.rows.filter((row) => row.file === 'kasov-bon.png').map((row) => row.field)).toEqual(['брой документи', 'не е фактура']);
    expect(run.rows.filter((row) => row.file === 'nechetim.pdf').map((row) => row.field)).toEqual(['нищо не е попълнено']);
    expect(run.rows.filter((row) => row.file === 'dva-dokumenta.pdf' && row.field === 'номер').map((row) => [row.document, row.read])).toEqual([[1, '0000000345'], [2, '0000061207']]);
    expect(run.rows.find((row) => row.file === 'faktura-hotel.pdf' && row.field === 'редове по ставка')?.expected).toBe('expense_reduced_9: 180,00 + 16,20; expense_standard_20: 35,00 + 7,00');
    expect(run.rows.find((row) => row.file === 'faktura-usd.pdf' && row.field === 'редове по ставка')?.expected).toBe('expense_reverse_charge: 240,00 + 0,00');
    // The printed sums lead, even when they are not the sum of the lines.
    expect(run.rows.find((row) => row.file === 'faktura-greshen-sbor.pdf' && row.field === 'редове по ставка')?.expected).toBe('expense_standard_20: 310,00 + 62,00');
  }, 120_000);

  test('a file the scanner of local work does not know fails, as a model that does not answer', async () => {
    const sha256 = createHash('sha256').update('not a sample').digest('hex');
    await expect(new SamplesScanner().scan({ pages: [], pageCount: 1, company: SAMPLE_COMPANY, file: { sha256 } })).rejects.toThrow('knows only the sample files');
    // And a sample is known by its bytes, whatever its name.
    const bytes = readFileSync(join(SAMPLES_DIR, 'kasov-bon.png'));
    const receipt = await new SamplesScanner().scan({ pages: [], pageCount: 1, company: SAMPLE_COMPANY, file: { sha256: createHash('sha256').update(bytes).digest('hex') } });
    expect(receipt.documents.map((document) => [document.notInvoice, document.kind.value])).toEqual([['касова бележка', null]]);
  });

  test('the scanner of local work knows the documents of „Фючър Екс“ too, with the recipient each names', async () => {
    const of = async (file: string) => {
      const sha256 = createHash('sha256').update(readFileSync(join(FUTUREX_SAMPLES_DIR, file))).digest('hex');
      const [document] = (await new SamplesScanner().scan({ pages: [], pageCount: 1, company: SAMPLE_COMPANY, file: { sha256 } })).documents;
      return [document?.supplier.name.value, document?.recipient.eik.value, document?.currency.value, document?.grossCents.value, document?.rateLines.map((line) => line.treatment.value)];
    };
    expect(await of('Hotel-Rila-2291.pdf')).toEqual(['Хотел Рила АД', '206123451', 'EUR', 23820, ['expense_reduced_9', 'expense_standard_20']]);
    // The address of the supplier as printed, and in the parts a counterparty keeps it in; a part that is not printed is empty.
    const sha256 = createHash('sha256').update(readFileSync(join(FUTUREX_SAMPLES_DIR, 'Hotel-Rila-2291.pdf'))).digest('hex');
    const [hotel] = (await new SamplesScanner().scan({ pages: [], pageCount: 1, company: SAMPLE_COMPANY, file: { sha256 } })).documents;
    const { address, street, streetNumber, city, postalCode, region } = hotel?.supplier ?? {};
    expect([address?.value, street?.value, streetNumber?.value, city?.value, postalCode?.value, region?.value]).toEqual(['гр. Банско, ул. „Пирин“ 96', 'ул. „Пирин“', '96', 'Банско', null, null]);
    expect(await of('Cloudbase-INV-2026-1187.pdf')).toEqual(['Cloudbase Inc.', '206123451', 'USD', 24000, ['expense_reverse_charge']]);
    expect(await of('Office-Market-0000910034.pdf')).toEqual(['Офис Маркет ООД', '205987658', 'EUR', 4800, ['expense_standard_20']]);
  });

  test('the scanner of local work gives the place of a field as a scan would: in pixels of the image of its page', async () => {
    const scanner = new SamplesScanner();
    // A sheet A4 as the scan gets it: 1624 x 2296 pixels of 595,28 x 841,89 points, 2,728 pixels a point.
    const page = (pageNumber: number) => ({ pageNumber, bytes: new Uint8Array(), mime: 'image/jpeg', width: 1624, height: 2296 });
    const of = (file: string, pages: number[]) =>
      scanner.scan({ pages: pages.map(page), pageCount: pages.length, company: SAMPLE_COMPANY, file: { sha256: createHash('sha256').update(readFileSync(join(SAMPLES_DIR, file))).digest('hex') } });

    // The number of the hotel is printed at 94,25 and 78 points, 69,99 x 12,8.
    const [hotel] = (await of('faktura-hotel.pdf', [1])).documents;
    expect(hotel?.number.box).toEqual({ page: 1, x: 257, y: 213, width: 191, height: 35 });
    expect(hotel?.rateLines.map((line) => line.vatCents.box?.y)).toEqual([897, 995]);
    // What the sheet does not print has no place.
    expect(hotel?.supplier.iban.box).toBeNull();

    // The second document of a file is on its second page.
    const two = (await of('dva-dokumenta.pdf', [1, 2])).documents;
    expect(two.map((document) => document.number.box?.page)).toEqual([1, 2]);
    // A smudged number is not read, and its place is known: the label over the picture says so.
    const [smudged] = (await of('faktura-razmazan-nomer.png', [1])).documents;
    expect(smudged?.number).toMatchObject({ value: null, box: { page: 1 } });

    // The cash receipt has no places at all, and neither has a file whose pages have no image.
    const boxes = (document: (typeof two)[number] | undefined) => [document?.number.box, document?.issueDate.box, document?.supplier.name.box, document?.grossCents.box];
    expect(boxes((await of('kasov-bon.png', [1])).documents[0])).toEqual([null, null, null, null]);
    expect(boxes((await of('faktura-hotel.pdf', [])).documents[0])).toEqual([null, null, null, null]);
  });

  test('what misses is said: a value given as sure for a smudged number, an invented value on an empty page, a missing document', () => {
    const smudged = samples.find((sample) => sample.file === 'faktura-razmazan-nomer.png');
    const empty = samples.find((sample) => sample.file === 'nechetim.pdf');
    const two = samples.find((sample) => sample.file === 'dva-dokumenta.pdf');
    if (smudged === undefined || empty === undefined || two === undefined) throw new Error('A sample is missing');
    const scanner = new SamplesScanner();
    const of = (sample: SampleFile) => scanner.scan({ pages: [{ pageNumber: 1, bytes: new Uint8Array(), mime: 'image/jpeg', width: 1, height: 1 }], pageCount: 1, company: SAMPLE_COMPANY, file: { sha256: createHash('sha256').update(readFileSync(join(SAMPLES_DIR, sample.file))).digest('hex') } });
    return Promise.all([of(smudged), of(two)]).then(([smudgedRead, twoRead]) => {
      const [document] = smudgedRead.documents;
      if (document === undefined) throw new Error('No document');
      // Sure of the true number, with no note: the digit is not in the image, so it was not read.
      const sure = compareScan(smudged, { documents: [{ ...document, number: { value: '0000002318', box: null, note: null } }] });
      expect(sure.filter((row) => !row.ok).map((row) => [row.field, row.read])).toEqual([['номер (зацапан)', '0000002318 (без бележка)']]);
      // A choice without the true number sends the person the wrong way.
      const astray = compareScan(smudged, { documents: [{ ...document, number: { value: null, box: null, note: 'Зацапано', options: ['0000002308', '0000002378'] } }] });
      expect(astray.filter((row) => !row.ok).map((row) => row.field)).toEqual(['номер (зацапан)']);

      const invented = compareScan(empty, { documents: [document] });
      expect(invented).toHaveLength(1);
      expect(invented[0]).toMatchObject({ field: 'нищо не е попълнено', ok: false });

      const one = compareScan(two, { documents: twoRead.documents.slice(0, 1) });
      expect(one.filter((row) => !row.ok).map((row) => [row.field, row.expected, row.read])).toEqual([['брой документи', '2', '1']]);
    });
  });

  test('the whole way with the scanner that asks Claude, against the fake: every file is sent as its pages, and the two wrong answers are the two rows that miss', async () => {
    wrong.set('faktura-hotel.pdf', (answer) => {
      const [document] = answer.documents;
      if (document !== undefined) document.total = said('238,00');
    });
    wrong.set('faktura-usd.pdf', (answer) => {
      const [document] = answer.documents;
      // A model that takes the dollars for euro.
      if (document !== undefined) document.currency = said('EUR');
    });
    const scanner = new ClaudeScanner({ apiKey: 'sk-ant-test', model: 'claude-haiku-5-5', baseURL: fake.url });
    const run = await measureAccuracy(scanner);

    expect(run.failed).toEqual([]);
    expect(fake.requests).toHaveLength(14);
    expect(new Set(fake.requests.map((request) => request['model']))).toEqual(new Set(['claude-haiku-5-5']));
    // dva-dokumenta.pdf is the last file and has two pages: two images in its request.
    const images = fake.requests.map((request) => (request['messages'] as { content: { type: string }[] }[])[0]?.content.filter((block) => block.type === 'image').length);
    expect(images).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);

    expect(run.rows.filter((row) => !row.ok).map((row) => [row.file, row.field, row.expected, row.read])).toEqual([
      ['faktura-hotel.pdf', 'общо', '238,20', '238,00'],
      ['faktura-usd.pdf', 'валута', 'USD', 'EUR'],
    ]);

    const report = accuracyReport(run, { model: 'claude-haiku-5-5', prompt: 'test' });
    expect(report).toContain(`Общо: ${run.rows.length - 2} от ${run.rows.length} полета са прочетени вярно, в 14 файла.`);
    // Thirteen invoices are measured field by field: twelve files with one, and the file with two.
    expect(report).toContain('| общо | 12 | 13 |');
    expect(report).toContain('| валута | 12 | 13 |');
    expect(report).toContain('| faktura-hotel.pdf | 1 | общо | 238,20 | 238,00 |');
    expect(report).not.toContain('Сканирането не успя');

    // A scan that fails is in the result, and the other files are still measured.
    const refusing = await startFakeMessagesApi(() => ({ stopReason: 'refusal', refusalCategory: 'cyber' }));
    try {
      const failed = await measureAccuracy(new ClaudeScanner({ apiKey: 'sk-ant-test', model: 'claude-haiku-5-5', baseURL: refusing.url }), undefined, ['faktura-telekom.pdf']);
      expect(failed).toEqual({ rows: [], failed: [{ file: 'faktura-telekom.pdf', error: 'The model refused the scan (cyber)' }] });
      expect(accuracyReport(failed, { model: 'm', prompt: 'p' })).toContain('- faktura-telekom.pdf: The model refused the scan (cyber)');
    } finally {
      await refusing.close();
    }
  }, 120_000);
});
