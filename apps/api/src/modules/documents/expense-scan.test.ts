// The scan fills the expense, against a real database and without Claude: a scanner of the test says what it read, and
// the job writes it by the rule of the expense, as the AI. One file with several documents gives an expense for each; a
// scan that fails or is refused leaves the expense to be filled by hand; „Сканирай наново“ replaces what an expense that
// awaits a confirmation holds. The world is the one of the prototype: „Фючър Екс ЕООД“ and the invoice of „Хотел Рила“.
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Client } from 'pg';
import { type Expense, type UploadedExpense, createCompanySchema } from '@invoicely/shared';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/index.ts';
import { Clock } from '../../common/clock/index.ts';
import { Database, runMigrations } from '../../common/db/index.ts';
import { AppError } from '../../common/errors/index.ts';
import { Jobs } from '../../common/jobs/index.ts';
import { type ViesAnswer, ViesClient } from '../../common/registry/index.ts';
import { CompaniesService } from '../companies/index.ts';
import { CounterpartiesService } from '../counterparties/index.ts';
import { FilesService } from '../files/index.ts';
import { FxService } from '../fx/index.ts';
import { WorkspacesService } from '../workspaces/index.ts';
import { type ExpenseScanner, OffScanner, type ScanInput, type ScanResult, ScanRefusedError, type ScannedDocument, unreadDocument } from './expense-scanner.ts';
import { ExpensesService } from './expenses.service.ts';

const OWNER_URL = process.env['TEST_MIGRATIONS_DATABASE_URL'] ?? '';
const API_URL = process.env['TEST_DATABASE_URL'] ?? '';
const HAS_DATABASE = OWNER_URL !== '' && API_URL !== '';

// 17.12.2026 in Sofia.
class SetClock extends Clock {
  at = new Date('2026-12-17T10:00:00Z');
  override now(): Date {
    return this.at;
  }
}

class MemoryStorage {
  readonly configured = true;
  readonly kept = new Map<string, Uint8Array>();
  put(path: string, bytes: Uint8Array): Promise<void> {
    this.kept.set(path, bytes);
    return Promise.resolve();
  }
  signedUrl(path: string): Promise<string> {
    return Promise.resolve(`https://storage.test/${path}?signed`);
  }
  signedUrls(paths: readonly string[]): Promise<string[]> {
    return Promise.all(paths.map((path) => this.signedUrl(path)));
  }
  get(path: string): Promise<Uint8Array> {
    const bytes = this.kept.get(path);
    return bytes === undefined ? Promise.reject(new Error('No such file')) : Promise.resolve(bytes);
  }
  remove(paths: readonly string[]): Promise<void> {
    for (const path of paths) this.kept.delete(path);
    return Promise.resolve();
  }
}

// VIES of the test: it answers what the test set, and keeps what it was asked.
class FakeVies extends ViesClient {
  answer: ViesAnswer = { status: 'found', name: 'ХОТЕЛ РИЛА АД', address: null };
  asked: string[] = [];
  constructor() {
    super('http://127.0.0.1:9');
  }
  override lookupBg(eik: string): Promise<ViesAnswer> {
    this.asked.push(`BG${eik}`);
    return Promise.resolve(this.answer);
  }
  override lookup(vatNumber: string): Promise<ViesAnswer> {
    this.asked.push(vatNumber);
    return Promise.resolve(this.answer);
  }
}

// The scanner of the test: it says what the test told it to, and counts how many times it was asked.
class ScriptedScanner implements ExpenseScanner {
  reads: (input: ScanInput) => ScanResult = () => {
    throw new Error('The scanner of the test was told nothing');
  };
  asked = 0;
  scan(input: ScanInput): Promise<ScanResult> {
    this.asked += 1;
    try {
      return Promise.resolve(this.reads(input));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

// The form of an expense as the drawer sends it back: what a person may change, with the version read.
function formOf(expense: Expense) {
  const { supplierName, supplierEik, supplierVatNumber, supplierCountry, supplierIban, supplierStreet, supplierStreetNumber, supplierCity, supplierPostalCode, supplierRegion, recipientName, recipientEik, recipientVatNumber, kind, number, issueDate, taxEventDate, receivedDate, dueDate, description, correctedNumber, correctedIssueDate, currency, lines, grossCents, version } = expense;
  return { supplierName, supplierEik, supplierVatNumber, supplierCountry, supplierIban, supplierStreet, supplierStreetNumber, supplierCity, supplierPostalCode, supplierRegion, recipientName, recipientEik, recipientVatNumber, kind, number, issueDate, taxEventDate, receivedDate, dueDate, description, correctedNumber, correctedIssueDate, currency, lines, grossCents, version };
}

const read = <Value>(value: Value) => ({ value, box: null, note: null });
const NONE = { value: null, box: null, note: null };
// „Хотел Рила“ as a scan reads it: the night at 9% and the dinner at 20%, 238,20 in all; the number with its place.
function hotelOf(pages: number[], more: Partial<ScannedDocument> = {}): ScannedDocument {
  return {
    ...unreadDocument(pages, ''),
    kind: read('invoice' as const),
    number: { value: '0000004512', box: { page: pages[0] ?? 1, x: 900, y: 120, width: 240, height: 36 }, note: null },
    issueDate: read('2026-12-10'),
    taxEventDate: read('2026-12-10'),
    supplier: { name: read('Хотел Рила АД'), eik: read('175074752'), vatNumber: read('BG175074752'), country: read('BG'), address: read('гр. Рила, ул. „Спортна“ 2'), street: read('ул. „Спортна“'), streetNumber: read('2'), city: read('Рила'), postalCode: NONE, region: NONE, iban: NONE },
    recipient: { name: read('Фючър Екс ЕООД'), eik: read('206450255'), vatNumber: read('BG206450255') },
    currency: read('EUR'),
    rateLines: [
      { treatment: read('expense_reduced_9'), netCents: read(18000), vatCents: read(1620) },
      { treatment: read('expense_standard_20'), netCents: read(3500), vatCents: read(700) },
    ],
    grossCents: read(23820),
    description: read('Хотел'),
    note: null,
    ...more,
  };
}

const YOAN: AuthUser = { id: randomUUID(), email: `yoan-${randomUUID()}@futurex.test`, sessionId: null, fullName: 'Йоан Димитров' };
const IVA: AuthUser = { id: randomUUID(), email: `iva-${randomUUID()}@nikolova.test`, sessionId: null, fullName: 'Ива Николова' };
const FUTURE_X = { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255', vatRegisteredFrom: '2026-09-01' };
const DIMI_CONSULT = { name: 'Дими Консулт ООД', eik: '131071587' };

function pdf(title: string, pages = 1): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    for (let page = 1; page <= pages; page += 1) {
      if (page > 1) doc.addPage();
      doc.fontSize(30).text(`${title} ${page}/${pages}`, 72, 72);
    }
    doc.end();
  });
}

async function refusalOf(work: Promise<unknown>): Promise<{ code: string; status: number; message: string }> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.status, message: error.message };
    throw error;
  }
  throw new Error('The request was not refused');
}

describe.runIf(HAS_DATABASE)('the scan fills the expense', () => {
  let owner: Client;
  let api: Client;
  let db: Database;
  let jobs: Jobs;
  let files: FilesService;
  let expenses: ExpensesService;
  let scanner: ScriptedScanner;
  let vies: FakeVies;
  let futureX: string;
  let dimiConsult: string;
  const clock = new SetClock();
  const ORIGIN = 'http://api.test';

  const upload = async (title: string, pages = 1): Promise<string> =>
    ((await expenses.upload(YOAN, futureX, { bytes: await pdf(title, pages), originalName: `${title}.pdf` }, randomUUID())) as UploadedExpense).expenseId;
  const scan = (documentId: string, lastAttempt = false) => expenses.scan({ companyId: futureX, documentId }, lastAttempt);
  const get = (id: string): Promise<Expense> => expenses.get(YOAN, futureX, id, ORIGIN);
  const flagged = (expense: Expense) => expense.problems.map((p) => [p.severity, p.field, p.text]);
  const trail = async (id: string) =>
    (await owner.query("select action, actor_kind, actor_user_id::text as actor from app.audit_log where table_name = 'documents' and row_id = $1 order by at, id", [id])).rows as { action: string; actor_kind: string; actor: string | null }[];
  const scanJobs = async (documentId: string): Promise<number> =>
    Number((await api.query("select count(*) as n from pgboss.job where name = 'documents.scan' and data ->> 'documentId' = $1", [documentId])).rows[0].n);
  const expensesOfFile = async (id: string) =>
    (await owner.query('select d.id::text as id, d.status, d.page_numbers as pages from app.documents d where d.file_id = (select file_id from app.documents where id = $1) order by d.created_at, d.id', [id])).rows as { id: string; status: string; pages: number[] | null }[];

  beforeAll(async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('The checks against the database ask no network')));
    const failures: string[] = [];
    const migrated = await runMigrations(OWNER_URL, { log: () => undefined, warn: () => undefined, error: (message: string) => failures.push(message) });
    expect(failures).toEqual([]);
    expect(migrated).toBe(true);

    owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    api = new Client({ connectionString: API_URL });
    await api.connect();
    db = new Database(API_URL, 4);
    jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    await jobs.start();
    files = new FilesService(db, clock, new MemoryStorage());
    vies = new FakeVies();
    scanner = new ScriptedScanner();
    expenses = new ExpensesService(db, clock, jobs, files, scanner, vies, new CounterpartiesService(db, clock, vies), new FxService(db, clock));

    const workspaces = new WorkspacesService(db, clock, 'http://localhost:5173');
    const companies = new CompaniesService(db, clock, workspaces, new ViesClient('http://127.0.0.1:9'), { exist: () => Promise.resolve(false) });
    const [workspace] = (await workspaces.me(YOAN)).workspaces;
    if (workspace === undefined) throw new Error('The first login made no workspace');
    await workspaces.me(IVA);
    const make = async (party: { name: string; eik: string; vatNumber?: string; vatRegisteredFrom?: string }): Promise<string> => {
      const body = createCompanySchema.parse({ ...party, startDate: '2026-09-01' });
      const input = { ...body, vatNumber: body.vatNumber ?? null, vatRegisteredFrom: body.vatRegisteredFrom ?? null, street: body.street ?? null, streetNo: body.streetNo ?? null, city: body.city ?? null, postalCode: body.postalCode ?? null, region: null, phone: null, email: null, registeredOn: null };
      return ((await companies.create(YOAN, workspace.id, input, randomUUID())) as { id: string }).id;
    };
    futureX = await make(FUTURE_X);
    dimiConsult = await make(DIMI_CONSULT);
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await jobs?.stop();
    await db?.onModuleDestroy();
    await api?.end();
    await owner?.end();
  });

  test('the answer of VIES comes with the scan: nobody sees the expense waiting without it, and its block in „За проверка“ counts what its drawer lists', async () => {
    const id = await upload('Хотел Рила без VIES');
    scanner.reads = (input) => ({ documents: [hotelOf(input.pages.map((page) => page.pageNumber), { number: read('0000004601') })] });
    const pendingOf = async () => (await expenses.pending(YOAN, futureX, ORIGIN)).items.find((item) => item.id === id);
    // VIES does not answer; while it is asked, the list shows the expense still being scanned.
    const seen: (string | undefined)[] = [];
    const ask = vies.lookupBg.bind(vies);
    vies.lookupBg = async (eik) => {
      seen.push((await pendingOf())?.status);
      return ask(eik);
    };
    vies.answer = { status: 'unavailable' };
    try {
      await scan(id);
    } finally {
      vies.lookupBg = ask;
      vies.answer = { status: 'found', name: 'ХОТЕЛ РИЛА АД', address: null };
      vies.asked = [];
    }
    expect(seen).toEqual(['scanning']);

    const drawer = await get(id);
    expect(flagged(drawer)).toEqual([['warning', 'supplierEik', 'VIES не отговаря: доставчикът не е проверен. Провери го по снимката.']]);
    const block = await pendingOf();
    expect([block?.status, block?.errorCount, block?.warningCount]).toEqual(['awaiting_confirmation', 0, 1]);
  });

  test('the hotel fills itself and nothing is flagged; the supplier is checked; the trail says the AI scanned and the person fixed', async () => {
    const id = await upload('Хотел Рила');
    scanner.reads = (input) => ({ documents: [hotelOf(input.pages.map((page) => page.pageNumber))] });
    await scan(id);

    const hotel = await get(id);
    expect(hotel).toMatchObject({
      status: 'awaiting_confirmation', kind: 'invoice', supplierName: 'Хотел Рила АД', supplierEik: '175074752', supplierVatNumber: 'BG175074752', supplierCountry: 'BG',
      supplierIban: null, number: '0000004512', issueDate: '2026-12-10', taxEventDate: '2026-12-10', receivedDate: '2026-12-17', dueDate: null, description: 'Хотел',
      currency: 'EUR', grossCents: 23820,
    });
    expect(hotel.lines.map((line) => [line.netCents, line.vatCents])).toEqual([[18000, 1620], [3500, 700]]);
    expect(flagged(hotel)).toEqual([]);
    expect(hotel.pages.map((page) => page.pageNumber)).toEqual([1]);
    // The place the scan gave of the number, as the drawer marks it on the page; nothing is flagged, so it has no label.
    expect(hotel.places).toEqual([{ field: 'number', page: 1, x: 900, y: 120, width: 240, height: 36, read: '0000004512', severity: null }]);
    // VIES was asked for the supplier the scan read, before the scan was written.
    expect(vies.asked).toEqual(['BG175074752']);
    expect(hotel.supplierCheck).toMatchObject({ tone: 'ok' });

    // As kept: the sums of the lines as printed (180,00 + 35,00 and 16,20 + 7,00), the recipient and the address as
    // printed, and what the scan read next to the field, with its place on the page.
    const { rows } = await owner.query(
      `select net_cents::int as net, vat_cents::int as vat, issuer_snapshot as recipient, counterparty_snapshot ->> 'address' as address,
              field_sources -> 'number' as number, field_sources -> 'gross' as gross, page_numbers as pages, counterparty_id
         from app.documents where id = $1`,
      [id],
    );
    expect(rows).toEqual([
      {
        net: 21500, vat: 2320, recipient: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' }, address: 'гр. Рила, ул. „Спортна“ 2',
        number: { scanned: '0000004512', box: { page: 1, x: 900, y: 120, width: 240, height: 36 } }, gross: { scanned: '238,20', box: null }, pages: [1], counterparty_id: null,
      },
    ]);

    // A person fixes the description: the trail keeps who did what.
    const form = formOf(hotel);
    await expenses.update(YOAN, futureX, id, { ...form, description: 'Нощувка и вечеря' }, ORIGIN);
    expect(await trail(id)).toEqual([
      { action: 'insert', actor_kind: 'user', actor: YOAN.id },
      { action: 'update', actor_kind: 'ai', actor: null },
      { action: 'update', actor_kind: 'user', actor: YOAN.id },
    ]);
    const lines = await owner.query("select actor_kind, count(*)::int as n from app.audit_log where table_name = 'document_vat_totals' and changes::text like '%' || $1 || '%' group by 1 order by 1", [id]);
    expect(lines.rows.map((row) => row.actor_kind)).toEqual(['ai', 'user']);

    // Another company, and a person without an access, find nothing of it.
    expect(await refusalOf(expenses.get(YOAN, dimiConsult, id, ORIGIN))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(await refusalOf(expenses.get(IVA, futureX, id, ORIGIN))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  test('a recipient the scan misread, a kind and a currency it did not read: nothing is guessed, and the expense is confirmed only after a person corrects the one and chooses the others', async () => {
    const id = await upload('Офис Маркет');
    vies.answer = { status: 'found', name: 'ОФИС МАРКЕТ ООД', address: null };
    // The last digit of the ЕИК of the recipient is read as 6 for 5; the title of the document is torn off, and no sum has a currency.
    const office = (pages: number[], more: Partial<ScannedDocument> = {}) =>
      hotelOf(pages, {
        number: read('0000007001'),
        supplier: {
          name: read('Офис Маркет ООД'), eik: read('999000533'), vatNumber: read('BG999000533'), country: read('BG'), iban: NONE,
          address: read('гр. София, бул. „България“ 81'), street: read('бул. „България“'), streetNumber: read('81'), city: read('София'), postalCode: NONE, region: NONE,
        },
        ...more,
      });
    scanner.reads = () => ({
      documents: [office([1], { kind: { value: null, box: null, note: 'Заглавието е откъснато' }, currency: NONE, recipient: { name: read('Фючър Екс ЕООД'), eik: read('206450256'), vatNumber: NONE } })],
    });
    await scan(id);

    const read1 = await get(id);
    expect(read1).toMatchObject({
      status: 'awaiting_confirmation', kind: null, currency: null, grossCents: 23820, euro: null,
      recipientName: 'Фючър Екс ЕООД', recipientEik: '206450256', recipientVatNumber: null,
      supplierStreet: 'бул. „България“', supplierStreetNumber: '81', supplierCity: 'София', supplierPostalCode: null, supplierRegion: null,
    });
    expect(flagged(read1)).toEqual([
      ['error', 'kind', 'Видът на документа не е прочетен. Избери го по снимката.'],
      ['error', 'currency', 'Валутата не е прочетена от документа. Избери я по снимката.'],
      ['error', 'recipientEik', 'Получателят в документа е „Фючър Екс ЕООД“, ЕИК 206450256, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода.'],
      ['warning', 'kind', 'Заглавието е откъснато'],
    ]);
    // As kept: no kind and no currency, not an invoice in euro.
    const keptOf = async () => (await owner.query("select kind, currency, issuer_snapshot as recipient, counterparty_snapshot ->> 'address' as address, counterparty_id::text as counterparty from app.documents where id = $1", [id])).rows[0];
    expect(await keptOf()).toEqual({ kind: null, currency: null, recipient: { name: 'Фючър Екс ЕООД', eik: '206450256', vatNumber: null }, address: 'гр. София, бул. „България“ 81', counterparty: null });
    expect((await expenses.pending(YOAN, futureX, ORIGIN)).items.find((item) => item.id === id)).toMatchObject({ kind: null, currency: null, grossCents: 23820, errorCount: 3 });
    expect(await refusalOf(expenses.confirm(YOAN, futureX, id, { version: read1.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_HAS_ERRORS', status: 409 });

    // The person chooses the kind and the currency: the recipient still stops it.
    const chosen = await expenses.update(YOAN, futureX, id, { ...formOf(read1), kind: 'invoice', currency: 'EUR' }, ORIGIN);
    expect(flagged(chosen).map(([severity, field]) => [severity, field])).toEqual([['error', 'recipientEik']]);
    // „Отхвърли“ still opens on „Не е на тази фирма“, for a document that is for another company indeed.
    expect(chosen.suggestedRejectReason).toBe('not_ours');
    expect(await refusalOf(expenses.confirm(YOAN, futureX, id, { version: chosen.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_HAS_ERRORS' });
    // And corrects the ЕИК by the picture: the change is the person's in the trail, as of any other field.
    const corrected = await expenses.update(YOAN, futureX, id, { ...formOf(chosen), recipientEik: '206450255' }, ORIGIN);
    expect([flagged(corrected), corrected.recipientEik, corrected.suggestedRejectReason]).toEqual([[], '206450255', null]);
    const [last] = (await owner.query("select actor_kind, actor_user_id::text as actor, changes::text as changes from app.audit_log where table_name = 'documents' and row_id = $1 order by at desc, id desc limit 1", [id])).rows;
    expect([last.actor_kind, last.actor]).toEqual(['user', YOAN.id]);
    expect(last.changes).toContain('issuer_snapshot');
    expect(last.changes).toContain('206450255');

    // Confirmed: the new counterparty has the address in the parts the form showed; the line as printed stays in the expense.
    const confirmed = await expenses.confirm(YOAN, futureX, id, { version: corrected.version }, ORIGIN);
    expect(confirmed.status).toBe('confirmed');
    const kept = await keptOf();
    expect(kept).toMatchObject({ kind: 'invoice', currency: 'EUR', recipient: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: null }, address: 'гр. София, бул. „България“ 81' });
    const addressOf = async (counterpartyId: string) => (await owner.query('select name, street, street_no, city, postal_code, region from app.counterparties where id = $1', [counterpartyId])).rows[0];
    expect(await addressOf(kept.counterparty)).toEqual({ name: 'Офис Маркет ООД', street: 'бул. „България“', street_no: '81', city: 'София', postal_code: null, region: null });

    // A second document of the same supplier prints another address: it is linked to the counterparty the company has, whose address stays.
    const second = await upload('Офис Маркет втора');
    scanner.reads = () => ({
      documents: [office([1], { number: read('0000007002'), supplier: { ...office([1]).supplier, address: read('гр. Пловдив, ул. „Нова“ 1'), street: read('ул. „Нова“'), streetNumber: read('1'), city: read('Пловдив'), postalCode: read('4000') } })],
    });
    await scan(second);
    const read2 = await get(second);
    expect([flagged(read2), read2.supplierCity, read2.supplierCheck?.counterpartyId]).toEqual([[], 'Пловдив', kept.counterparty]);
    await expenses.confirm(YOAN, futureX, second, { version: read2.version }, ORIGIN);
    expect((await owner.query('select counterparty_id::text as counterparty from app.documents where id = $1', [second])).rows).toEqual([{ counterparty: kept.counterparty }]);
    expect(await addressOf(kept.counterparty)).toMatchObject({ street: 'бул. „България“', street_no: '81', city: 'София', postal_code: null });

    // A third document prints the supplier with its VAT number alone: the ЕИК is the digits of the VAT number, said to
    // be from it (not read by the scan, not typed), and by it the expense is linked to the counterparty the company has.
    const third = await upload('Офис Маркет трета');
    scanner.reads = () => ({ documents: [office([1], { number: read('0000007003'), supplier: { ...office([1]).supplier, eik: NONE } })] });
    await scan(third);
    const read3 = await get(third);
    expect([read3.supplierEik, read3.eikFromVatNumber, flagged(read3), read3.supplierCheck?.counterpartyId]).toEqual(['999000533', ['supplierEik'], [], kept.counterparty]);
    expect((await owner.query("select counterparty_snapshot ->> 'eik' as eik, field_sources -> 'supplierEik' as source from app.documents where id = $1", [third])).rows).toEqual([{ eik: '999000533', source: { fromVatNumber: true } }]);
    // VIES was asked by that ЕИК.
    expect(vies.asked.at(-1)).toBe('BG999000533');
    await expenses.confirm(YOAN, futureX, third, { version: read3.version }, ORIGIN);
    expect((await owner.query('select counterparty_id::text as counterparty from app.documents where id = $1', [third])).rows).toEqual([{ counterparty: kept.counterparty }]);
    expect((await owner.query("select count(*)::int as n from app.counterparties where company_id = $1 and eik = '999000533'", [futureX])).rows).toEqual([{ n: 1 }]);

    // The database keeps a confirmed expense with its kind and its currency, whoever asks.
    await expect(owner.query('update app.documents set currency = null where id = $1', [id])).rejects.toThrow(/documents_kind_currency_check/);
    await expect(owner.query('update app.documents set kind = null where id = $1', [id])).rejects.toThrow(/documents_kind_currency_check/);
    vies.answer = { status: 'found', name: 'ХОТЕЛ РИЛА АД', address: null };
  });

  test('a number that cannot be read is empty with the note why; between two values a person picks one, and the note goes', async () => {
    const fuel = await upload('Гориво');
    scanner.reads = () => ({ documents: [hotelOf([1], { number: { value: null, box: null, note: 'Номерът е на сгъвката на листа и не се чете' } })] });
    await scan(fuel);
    expect(flagged(await get(fuel)).filter(([, field]) => field === 'number')).toEqual([
      ['error', 'number', 'Липсва номерът на документа'],
      ['warning', 'number', 'Номерът е на сгъвката на листа и не се чете'],
    ]);

    const restaurant = await upload('Ресторант');
    scanner.reads = () => ({ documents: [hotelOf([1], { number: { value: '0000002318', box: null, note: 'Една цифра е размазана на снимката', options: ['0000002318', '0000002378'] } })] });
    await scan(restaurant);
    const before = await get(restaurant);
    expect(before.problems.filter((p) => p.field === 'number')).toEqual([
      { id: 'note:number:Една цифра е размазана на снимката', field: 'number', severity: 'warning', text: 'Една цифра е размазана на снимката', fields: ['number'], options: ['0000002318', '0000002378'] },
    ]);
    // One click on the other value is a change of the field.
    const form = formOf(before);
    const after = await expenses.update(YOAN, futureX, restaurant, { ...form, number: '0000002378' }, ORIGIN);
    expect([after.number, flagged(after)]).toEqual(['0000002378', []]);
  });

  test('a file with two documents gives two expenses, each with its pages; a cash receipt carries an error only a rejection fixes', async () => {
    const id = await upload('Два документа', 3);
    scanner.reads = () => ({
      documents: [
        hotelOf([1], { number: read('0000007001') }),
        { ...hotelOf([2, 3], { number: read('0000815') }), kind: { value: null, box: null, note: null }, notInvoice: 'касова бележка' },
      ],
    });
    await scan(id);

    const both = await expensesOfFile(id);
    expect(both.map((one) => [one.status, one.pages])).toEqual([['awaiting_confirmation', [1]], ['awaiting_confirmation', [2, 3]]]);
    const [first, second] = both;
    expect(first?.id).toBe(id);
    expect((await get(id)).pages.map((page) => page.pageNumber)).toEqual([1]);
    const receipt = await get(second?.id ?? '');
    expect(receipt.pages.map((page) => page.pageNumber)).toEqual([2, 3]);
    expect([receipt.receivedDate, receipt.fileName]).toEqual(['2026-12-17', 'Два документа.pdf']);
    expect(receipt.problems[0]).toEqual({
      id: 'note::Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.',
      field: null, severity: 'error', text: 'Документът е касова бележка, а не фактура или известие. Разходът може само да се отхвърли.', fields: [], rejectOnly: true,
    });

    // The new expense is of the upload of the file (its person), and the AI added it.
    expect((await owner.query('select created_by::text as by from app.documents where id = $1', [second?.id])).rows).toEqual([{ by: YOAN.id }]);
    expect((await trail(second?.id ?? '')).slice(0, 2)).toEqual([
      { action: 'insert', actor_kind: 'ai', actor: null },
      { action: 'update', actor_kind: 'ai', actor: null },
    ]);

    // Two blocks, each with the first page that is its own.
    const blocks = (await expenses.pending(YOAN, futureX, ORIGIN)).items.filter((item) => item.id === id || item.id === second?.id);
    expect(blocks).toHaveLength(2);
    expect(new Set(blocks.map((block) => block.firstPage?.url)).size).toBe(2);
    expect(blocks.find((block) => block.id === second?.id)).toMatchObject({ number: '0000815', errorCount: expect.any(Number) });

    // The first is scanned again: the document on the pages of the second stays the second's, no third expense comes.
    const version = (await get(id)).version;
    await expenses.rescan(YOAN, futureX, id, { version }, ORIGIN);
    await scan(id);
    expect((await expensesOfFile(id)).map((one) => one.pages)).toEqual([[1], [2, 3]]);
  });

  test('a scan that fails is tried again and after the last attempt leaves the note; a model that refuses is not asked again; the file is not lost', async () => {
    const failing = await upload('Не се чете');
    scanner.reads = () => {
      throw new Error('529 overloaded');
    };
    await expect(scan(failing)).rejects.toThrow('529 overloaded');
    expect((await get(failing)).status).toBe('scanning');
    await scan(failing, true);
    const failed = await get(failing);
    expect([failed.status, failed.fileName, failed.pages.length]).toEqual(['awaiting_confirmation', 'Не се чете.pdf', 1]);
    expect(flagged(failed).filter(([severity]) => severity === 'warning')).toEqual([['warning', null, 'Сканирането не успя. Сканирай наново или попълни на ръка.']]);

    const refusedId = await upload('Отказан');
    scanner.asked = 0;
    scanner.reads = () => {
      throw new ScanRefusedError('general_harms');
    };
    // Not the last attempt, and still over: the job does not fail, so the queue does not send it again.
    await scan(refusedId);
    expect(scanner.asked).toBe(1);
    const refused = await get(refusedId);
    expect([refused.status, refused.problems.some((p) => p.text === 'Сканирането не успя. Сканирай наново или попълни на ръка.')]).toEqual(['awaiting_confirmation', true]);
    // The failure is of the system, not of the AI: nothing was read.
    expect((await trail(refusedId)).map((row) => row.actor_kind)).toEqual(['user', 'system']);
  });

  test('„Сканирай наново“ replaces the values of an expense that awaits a confirmation, the typed ones too; it needs the version and the status', async () => {
    const id = await upload('Наново');
    scanner.reads = () => ({ documents: [hotelOf([1], { number: read('0000009999'), description: read('Нещо') })] });
    await scan(id);
    const scanned = await get(id);
    const form = formOf(scanned);
    const typed = await expenses.update(YOAN, futureX, id, { ...form, description: 'Написано на ръка', dueDate: '2026-12-31' }, ORIGIN);

    // With the version read before the change: refused, nothing is scanned.
    expect(await refusalOf(expenses.rescan(YOAN, futureX, id, { version: scanned.version }, ORIGIN))).toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
    expect(await scanJobs(id)).toBe(1);

    const again = await expenses.rescan(YOAN, futureX, id, { version: typed.version }, ORIGIN);
    expect(again.status).toBe('scanning');
    expect(await scanJobs(id)).toBe(2);
    // While it is scanned it is not scanned again, and not changed.
    expect(await refusalOf(expenses.rescan(YOAN, futureX, id, { version: again.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION', status: 409, message: 'Наново се сканира само разход, който чака потвърждение или е потвърден.' });

    // The scan failed this time: what the expense held stays, with the note.
    scanner.reads = () => {
      throw new Error('timeout');
    };
    await scan(id, true);
    const kept = await get(id);
    expect([kept.status, kept.description, kept.dueDate, kept.number]).toEqual(['awaiting_confirmation', 'Написано на ръка', '2026-12-31', '0000009999']);
    expect(kept.problems.map((p) => p.text)).toContain('Сканирането не успя. Сканирай наново или попълни на ръка.');

    // And now it reads: the new values take the place of the old, the typed ones too, and the note of the failure goes.
    await expenses.rescan(YOAN, futureX, id, { version: kept.version }, ORIGIN);
    scanner.reads = () => ({ documents: [hotelOf([1])] });
    await scan(id);
    const fresh = await get(id);
    expect([fresh.status, fresh.number, fresh.description, fresh.dueDate, fresh.receivedDate]).toEqual(['awaiting_confirmation', '0000004512', 'Хотел', null, '2026-12-17']);
    expect(fresh.lines.map((line) => [line.netCents, line.vatCents])).toEqual([[18000, 1620], [3500, 700]]);
    expect(fresh.problems.map((p) => p.text)).not.toContain('Сканирането не успя. Сканирай наново или попълни на ръка.');

    // Another company cannot have it scanned again.
    expect(await refusalOf(expenses.rescan(YOAN, dimiConsult, id, { version: fresh.version }, ORIGIN))).toMatchObject({ code: 'NOT_FOUND', status: 404 });
  });

  test('without a key for the AI „Сканирай наново“ takes nothing off the expense: it waits as it was, with the note that the scan is not on', async () => {
    const off = new ExpensesService(db, clock, jobs, files, new OffScanner(), vies, new CounterpartiesService(db, clock, vies), new FxService(db, clock));
    const id = await upload('Без ключ');
    scanner.reads = () => ({ documents: [hotelOf([1], { number: read('0000005555') })] });
    await scan(id);
    const before = await get(id);
    await off.rescan(YOAN, futureX, id, { version: before.version }, ORIGIN);
    await off.scan({ companyId: futureX, documentId: id }, false);
    const after = await get(id);
    expect([after.status, after.number, after.grossCents]).toEqual(['awaiting_confirmation', '0000005555', 23820]);
    expect(after.problems.map((p) => p.text)).toContain('Сканирането не е включено. Попълни разхода на ръка.');
  });
});
