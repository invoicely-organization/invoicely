// An uploaded file becomes an expense, against a real database: the upload keeps the file, adds the expense „Сканира
// се“ and sends its scan in one transaction; the job makes an image of each page and leaves the expense „Чака
// потвърждение“; the same file a second time adds nothing; another company sees nothing of it. The world is the one of
// the prototype: „Фючър Екс ЕООД“ and the invoice of „Хотел Рила“. The scanner is the one of an api without a key, and
// one of the test: Claude is never asked here.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { Client } from 'pg';
import { EXPENSE_FILE_MAX_BYTES, type PendingExpenses, type UploadedExpense, createCompanySchema } from '@invoicely/shared';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/index.ts';
import { Clock } from '../../common/clock/index.ts';
import { Database, runMigrations } from '../../common/db/index.ts';
import { AppError } from '../../common/errors/index.ts';
import { Jobs } from '../../common/jobs/index.ts';
import { ViesClient } from '../../common/registry/index.ts';
import { CompaniesService } from '../companies/index.ts';
import { CounterpartiesService } from '../counterparties/index.ts';
import { FilesService } from '../files/index.ts';
import { FxService } from '../fx/index.ts';
import { WorkspacesService } from '../workspaces/index.ts';
import { type ExpenseScanner, OffScanner, type ScanInput, unreadDocument } from './expense-scanner.ts';
import { ExpensesService } from './expenses.service.ts';

const OWNER_URL = process.env['TEST_MIGRATIONS_DATABASE_URL'] ?? '';
const API_URL = process.env['TEST_DATABASE_URL'] ?? '';
const HAS_DATABASE = OWNER_URL !== '' && API_URL !== '';

test.runIf(process.env['CI'] !== undefined)('in CI the checks against the database run: its two addresses are set', () => {
  expect(HAS_DATABASE).toBe(true);
});

// 17.12.2026, 23:30 in Sofia (21:30 UTC): the day of the upload is the day in Sofia.
class SetClock extends Clock {
  at = new Date('2026-12-17T21:30:00Z');
  override now(): Date {
    return this.at;
  }
}

// The files in memory, as the storage keeps them: by path.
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

// A scanner of the test: it reads nothing and says so in its own words, and keeps what it was given.
class NotingScanner implements ExpenseScanner {
  given: ScanInput | null = null;
  scan(input: ScanInput) {
    this.given = input;
    return Promise.resolve({ documents: [unreadDocument(input.pages.map((page) => page.pageNumber), 'Документът не е фактура')] });
  }
}

const YOAN: AuthUser = { id: randomUUID(), email: `yoan-${randomUUID()}@futurex.test`, sessionId: null, fullName: 'Йоан Димитров' };
// A person with a workspace of her own and no access to the companies of Йоан.
const IVA: AuthUser = { id: randomUUID(), email: `iva-${randomUUID()}@nikolova.test`, sessionId: null, fullName: 'Ива Николова' };

const FUTURE_X = { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255', vatRegisteredFrom: '2026-09-01' };
const DIMI_CONSULT = { name: 'Дими Консулт ООД', eik: '131071587' };

// The invoice of „Хотел Рила“: a PDF of `pages` sheets A4.
function hotelPdf(pages: number, title = 'Хотел Рила'): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const pdf = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    pdf.on('data', (part: Buffer) => parts.push(part));
    pdf.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    for (let page = 1; page <= pages; page += 1) {
      if (page > 1) pdf.addPage();
      pdf.fontSize(30).text(`${title} ${page}/${pages}`, 72, 72);
    }
    pdf.end();
  });
}

const RECEIPT_PNG = readFileSync(join(__dirname, '../../../fixtures/documents/samples/kasov-bon.png'));

async function refusalOf(work: Promise<unknown>): Promise<{ code: string; status: number; message: string }> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.status, message: error.message };
    throw error;
  }
  throw new Error('The request was not refused');
}

describe.runIf(HAS_DATABASE)('an uploaded file becomes an expense', () => {
  let owner: Client;
  // The tables of pg-boss are the api's own: the owner of the schema app does not read them.
  let api: Client;
  let db: Database;
  let jobs: Jobs;
  let storage: MemoryStorage;
  let files: FilesService;
  let expenses: ExpensesService;
  let futureX: string;
  let dimiConsult: string;
  const clock = new SetClock();

  const upload = async (companyId: string, bytes: Uint8Array, originalName: string, key: string = randomUUID(), user: AuthUser = YOAN) =>
    (await expenses.upload(user, companyId, { bytes, originalName }, key)) as UploadedExpense;
  const pending = (companyId: string, user: AuthUser = YOAN): Promise<PendingExpenses> => expenses.pending(user, companyId, 'http://api.test');
  const expenseRows = async (companyId: string) =>
    (await owner.query("select id::text as id, status from app.documents where company_id = $1 and direction = 'expense' order by created_at, id", [companyId])).rows as { id: string; status: string }[];
  const scanJobs = async (documentId: string): Promise<number> =>
    Number((await api.query("select count(*) as n from pgboss.job where name = 'documents.scan' and data ->> 'documentId' = $1", [documentId])).rows[0].n);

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
    // Several connections, so two uploads at the same moment really run side by side.
    db = new Database(API_URL, 4);
    // The jobs are sent, never taken here: the test calls the handler of the scan itself.
    jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    await jobs.start();
    storage = new MemoryStorage();
    files = new FilesService(db, clock, storage);
    expenses = new ExpensesService(db, clock, jobs, files, new OffScanner(), new ViesClient('http://127.0.0.1:9'), new CounterpartiesService(db, clock, new ViesClient('http://127.0.0.1:9')), new FxService(db, clock));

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

  test('a PDF of two pages: an expense „Сканира се“ with its job, then an image of each page and „Чака потвърждение“', async () => {
    const pdf = await hotelPdf(2);
    const uploaded = await upload(futureX, pdf, 'Хотел Рила 4512.pdf');
    expect(uploaded).toMatchObject({ status: 'scanning', alreadyUploaded: false });

    // The expense: of the file, received on the day of the upload in Sofia (17.12, not the 18.12 of UTC+2 past
    // midnight nor a day of UTC), with no kind, no currency and no sums at all (none is guessed), and its sums are
    // the printed ones.
    const { rows } = await owner.query(
      `select d.status, d.direction, d.kind, d.currency, d.source, d.totals_source, d.received_date::text as received, d.net_cents, d.vat_cents, d.gross_cents,
              d.created_by::text as created_by, f.original_name, f.mime, f.size::int as size
         from app.documents d join app.files f on f.id = d.file_id where d.id = $1`,
      [uploaded.expenseId],
    );
    expect(rows).toEqual([
      { status: 'scanning', direction: 'expense', kind: null, currency: null, source: 'upload', totals_source: 'printed', received: '2026-12-17', net_cents: null, vat_cents: null, gross_cents: null, created_by: YOAN.id, original_name: 'Хотел Рила 4512.pdf', mime: 'application/pdf', size: pdf.byteLength },
    ]);
    // Its scan was sent with it, once.
    expect(await scanJobs(uploaded.expenseId)).toBe(1);

    // While the scan runs the block has only the name of the file: no image yet, nothing flagged yet.
    expect((await pending(futureX)).items).toEqual([
      expect.objectContaining({ id: uploaded.expenseId, status: 'scanning', fileName: 'Хотел Рила 4512.pdf', firstPage: null, supplierName: null, number: null, issueDate: null, grossCents: null, errorCount: 0, warningCount: 0 }),
    ]);

    await expenses.scan({ companyId: futureX, documentId: uploaded.expenseId }, false);

    // One image for each page, in the size of the model, each a file of the company in the storage.
    const pages = await owner.query(
      `select p.page_number, p.page_count, p.width, p.height, i.mime, i.storage_path
         from app.file_pages p join app.documents d on d.file_id = p.file_id join app.files i on i.id = p.image_file_id
        where d.id = $1 order by p.page_number`,
      [uploaded.expenseId],
    );
    expect(pages.rows).toEqual([
      { page_number: 1, page_count: 2, width: 1624, height: 2296, mime: 'image/jpeg', storage_path: expect.any(String) },
      { page_number: 2, page_count: 2, width: 1624, height: 2296, mime: 'image/jpeg', storage_path: expect.any(String) },
    ]);
    for (const page of pages.rows) {
      expect(String(page.storage_path).startsWith(`${futureX}/`)).toBe(true);
      expect(storage.kept.has(page.storage_path)).toBe(true);
    }

    // The block now: the image of the first page, „Чака потвърждение“, and what is flagged: the five required fields
    // are missing (errors), and the scan is not on (a warning).
    const [block] = (await pending(futureX)).items;
    expect(block).toMatchObject({ id: uploaded.expenseId, status: 'awaiting_confirmation', errorCount: 7, warningCount: 1, grossCents: null });
    expect(block?.firstPage).toEqual({ url: `https://storage.test/${pages.rows[0].storage_path}?signed`, expiresAt: '2026-12-17T21:35:00.000Z', width: 1624, height: 2296 });
    const notes = await owner.query('select scan_notes, version from app.documents where id = $1', [uploaded.expenseId]);
    expect(notes.rows).toEqual([{ scan_notes: [{ field: null, severity: 'warning', text: 'Сканирането не е включено. Попълни разхода на ръка.' }], version: 2 }]);

    // The trail: the user uploaded, the system scanned.
    const trail = await owner.query("select action, actor_kind, actor_user_id::text as actor from app.audit_log where table_name = 'documents' and row_id = $1 order by at, id", [uploaded.expenseId]);
    expect(trail.rows).toEqual([
      { action: 'insert', actor_kind: 'user', actor: YOAN.id },
      { action: 'update', actor_kind: 'system', actor: null },
    ]);

    // The job run again changes nothing: the expense is no longer being scanned.
    await expenses.scan({ companyId: futureX, documentId: uploaded.expenseId }, false);
    expect((await owner.query('select version from app.documents where id = $1', [uploaded.expenseId])).rows).toEqual([{ version: 2 }]);
  });

  test('the same file a second time leads to its expense and adds nothing; a repeat with the same key gets the same answer', async () => {
    const pdf = await hotelPdf(1, 'Вивател');
    const key = randomUUID();
    const first = await upload(futureX, pdf, 'vivatel.pdf', key);
    expect(await upload(futureX, pdf, 'vivatel.pdf', key)).toEqual(first);
    const before = await expenseRows(futureX);

    // Under another name and after its scan: still the same file.
    await expenses.scan({ companyId: futureX, documentId: first.expenseId }, false);
    const again = await upload(futureX, pdf, 'Копие на vivatel.pdf');
    expect(again).toEqual({ expenseId: first.expenseId, status: 'awaiting_confirmation', alreadyUploaded: true });
    expect((await expenseRows(futureX)).map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(await scanJobs(first.expenseId)).toBe(1);

    // Two uploads of one new file at the same moment: one expense.
    const taxi = await hotelPdf(1, 'Жълти таксита');
    const both = await Promise.all([upload(futureX, taxi, 'taxi.pdf'), upload(futureX, taxi, 'taxi.pdf')]);
    expect(both[0].expenseId).toBe(both[1].expenseId);
    expect(both.map((one) => one.alreadyUploaded).sort()).toEqual([false, true]);

    // The same file in another company of the same person is an expense of that company.
    const other = await upload(dimiConsult, pdf, 'vivatel.pdf');
    expect(other.alreadyUploaded).toBe(false);
    expect(other.expenseId).not.toBe(first.expenseId);
  });

  test('a file of another kind, an empty one and one over 20 MB are refused, each with its text, and add nothing', async () => {
    const before = await expenseRows(futureX);
    const text = new TextEncoder().encode('Фактура № 4512');
    // Named and typed as a PDF by the browser: the bytes decide.
    expect(await refusalOf(upload(futureX, text, 'faktura.pdf'))).toEqual({ code: 'UNSUPPORTED_FILE_TYPE', status: 400, message: 'Този вид файл не се приема. Качи PDF, JPG или PNG.' });
    expect(await refusalOf(upload(futureX, new Uint8Array(), 'prazen.pdf'))).toEqual({ code: 'FILE_EMPTY', status: 400, message: 'Файлът е празен. Качи го наново.' });
    const large = new Uint8Array(EXPENSE_FILE_MAX_BYTES + 1);
    large.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    expect(await refusalOf(upload(futureX, large, 'golyam.pdf'))).toEqual({ code: 'FILE_TOO_LARGE', status: 400, message: 'Файлът е над 20 MB. Качи по-малък файл.' });
    expect(await refusalOf(expenses.upload(YOAN, futureX, null, randomUUID()))).toMatchObject({ code: 'FILE_NOT_UPLOADED', status: 422 });
    expect(await expenseRows(futureX)).toEqual(before);
  });

  test('a picture is one page, and a scanner gets the images of the pages and the data of the own company', async () => {
    const scanner = new NotingScanner();
    const withScanner = new ExpensesService(db, clock, jobs, files, scanner, new ViesClient('http://127.0.0.1:9'), new CounterpartiesService(db, clock, new ViesClient('http://127.0.0.1:9')), new FxService(db, clock));
    const uploaded = await upload(futureX, RECEIPT_PNG, 'bon.png');
    await withScanner.scan({ companyId: futureX, documentId: uploaded.expenseId }, false);

    expect(scanner.given?.company).toEqual({ name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' });
    expect(scanner.given?.pageCount).toBe(1);
    expect(scanner.given?.pages.map(({ bytes, ...page }) => ({ ...page, jpeg: bytes[0] === 0xff && bytes[1] === 0xd8 }))).toEqual([
      { pageNumber: 1, mime: 'image/jpeg', width: expect.any(Number), height: expect.any(Number), jpeg: true },
    ]);
    // What the scanner said of the whole document is the note of the expense.
    const notes = await owner.query('select status, scan_notes from app.documents where id = $1', [uploaded.expenseId]);
    expect(notes.rows).toEqual([{ status: 'awaiting_confirmation', scan_notes: [{ field: null, severity: 'warning', text: 'Документът не е фактура' }] }]);
  });

  test('a scan that fails is tried again; after the last attempt the file is kept and the expense waits with the note', async () => {
    // A file that starts as a PDF and is not one: no page can be drawn of it.
    const broken = new TextEncoder().encode('%PDF-1.7 смачкан файл');
    const uploaded = await upload(futureX, broken, 'smachkan.pdf');
    await expect(expenses.scan({ companyId: futureX, documentId: uploaded.expenseId }, false)).rejects.toThrow();
    expect((await owner.query('select status from app.documents where id = $1', [uploaded.expenseId])).rows).toEqual([{ status: 'scanning' }]);

    await expenses.scan({ companyId: futureX, documentId: uploaded.expenseId }, true);
    const after = await owner.query('select d.status, d.scan_notes, f.original_name from app.documents d join app.files f on f.id = d.file_id where d.id = $1', [uploaded.expenseId]);
    expect(after.rows).toEqual([
      { status: 'awaiting_confirmation', scan_notes: [{ field: null, severity: 'warning', text: 'Сканирането не успя. Сканирай наново или попълни на ръка.' }], original_name: 'smachkan.pdf' },
    ]);
    expect((await pending(futureX)).items.find((item) => item.id === uploaded.expenseId)).toMatchObject({ firstPage: null, errorCount: 7, warningCount: 1 });
  });

  test('another company sees neither the expense nor its file; a person without an access sees nothing', async () => {
    const ofFutureX = (await pending(futureX)).items.map((item) => item.id);
    const ofDimi = (await pending(dimiConsult)).items.map((item) => item.id);
    expect(ofFutureX.length).toBeGreaterThan(0);
    expect(ofDimi.filter((id) => ofFutureX.includes(id))).toEqual([]);

    // A file of „Фючър Екс“ asked for through „Дими Консулт“ is the same refusal as a file that does not exist.
    const { rows } = await owner.query("select file_id::text as id from app.documents where company_id = $1 and direction = 'expense' limit 1", [futureX]);
    const foreign = await refusalOf(files.downloadUrl(YOAN, dimiConsult, rows[0].id, 'http://api.test'));
    const missing = await refusalOf(files.downloadUrl(YOAN, dimiConsult, randomUUID(), 'http://api.test'));
    expect(foreign).toEqual(missing);
    expect(foreign).toMatchObject({ code: 'NOT_FOUND', status: 404 });

    // Ива has no access to the company: RLS shows her no expense, and her upload writes nothing.
    expect((await pending(futureX, IVA)).items).toEqual([]);
    const before = await expenseRows(futureX);
    await expect(upload(futureX, await hotelPdf(1, 'Офис Маркет'), 'office.pdf', randomUUID(), IVA)).rejects.toThrow();
    expect(await expenseRows(futureX)).toEqual(before);
  });

  test('a file is deleted with the images of its pages only when no document points to it', async () => {
    const pdf = await hotelPdf(2, 'Петрол Трейд');
    const uploaded = await upload(futureX, pdf, 'gorivo.pdf');
    await expenses.scan({ companyId: futureX, documentId: uploaded.expenseId }, false);
    const { rows } = await owner.query('select file_id::text as id from app.documents where id = $1', [uploaded.expenseId]);
    const fileId: string = rows[0].id;
    const paths = (await owner.query('select f.storage_path from app.files f where f.id = $1 or f.id in (select image_file_id from app.file_pages where file_id = $1)', [fileId])).rows.map((row) => String(row.storage_path));
    expect(paths).toHaveLength(3);

    // The expense still points to it: nothing goes.
    expect(await files.deleteIfUnused(YOAN, futureX, fileId)).toBe(false);
    expect(paths.every((path) => storage.kept.has(path))).toBe(true);
    expect((await owner.query('select count(*)::int as n from app.file_pages where file_id = $1', [fileId])).rows).toEqual([{ n: 2 }]);

    // Through another company the file is not there at all.
    expect(await files.deleteIfUnused(YOAN, dimiConsult, fileId)).toBe(false);

    // The expense is gone (its deletion comes with the drawer; here the owner of the database removes it).
    await owner.query('delete from app.documents where id = $1', [uploaded.expenseId]);
    expect(await files.deleteIfUnused(YOAN, futureX, fileId)).toBe(true);
    expect((await owner.query('select count(*)::int as n from app.files where storage_path = any($1)', [paths])).rows).toEqual([{ n: 0 }]);
    expect((await owner.query('select count(*)::int as n from app.file_pages where file_id = $1', [fileId])).rows).toEqual([{ n: 0 }]);
    expect(paths.some((path) => storage.kept.has(path))).toBe(false);
  });
});
