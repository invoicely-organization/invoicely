// The drawer of an expense against a real database: the form is typed by hand into an uploaded expense and kept with
// its version; what is flagged is worked out at every read; „Вярно е“ is kept; a change of the ЕИК asks VIES again and
// writes nothing into the counterparties; another company finds nothing. The world is the one of the prototype:
// „Фючър Екс ЕООД“ and the invoice of „Хотел Рила“ with two rates. VIES is a fake here: no network is asked.
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Client } from 'pg';
import { type Expense, type UpdateExpense, type UploadedExpense, createCompanySchema } from '@invoicely/shared';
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
import { DocumentsService } from './documents.service.ts';
import { OffScanner } from './expense-scanner.ts';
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

const YOAN: AuthUser = { id: randomUUID(), email: `yoan-${randomUUID()}@futurex.test`, sessionId: null, fullName: 'Йоан Димитров' };
const IVA: AuthUser = { id: randomUUID(), email: `iva-${randomUUID()}@nikolova.test`, sessionId: null, fullName: 'Ива Николова' };
const FUTURE_X = { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255', vatRegisteredFrom: '2026-09-01' };
const DIMI_CONSULT = { name: 'Дими Консулт ООД', eik: '131071587' };

function pdf(title: string): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    doc.on('data', (part: Buffer) => parts.push(part));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    doc.fontSize(30).text(title, 72, 72);
    doc.end();
  });
}

async function refusalOf(work: Promise<unknown>): Promise<{ code: string; status: number; message: string; details: unknown }> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.status, message: error.message, details: error.details };
    throw error;
  }
  throw new Error('The request was not refused');
}

describe.runIf(HAS_DATABASE)('the drawer of an expense', () => {
  let owner: Client;
  let db: Database;
  let jobs: Jobs;
  let expenses: ExpensesService;
  let documents: DocumentsService;
  let vies: FakeVies;
  let futureX: string;
  let dimiConsult: string;
  let t9: string;
  let t20: string;
  const clock = new SetClock();
  const ORIGIN = 'http://api.test';

  // An uploaded file whose scan is over: an expense that awaits a confirmation with nothing read.
  const uploaded = async (companyId: string, title: string): Promise<string> => {
    const { expenseId } = (await expenses.upload(YOAN, companyId, { bytes: await pdf(title), originalName: `${title}.pdf` }, randomUUID())) as UploadedExpense;
    await expenses.scan({ companyId, documentId: expenseId }, false);
    return expenseId;
  };
  // The form of „Хотел Рила“: 180,00 + 16,20 at 9% and 35,00 + 7,00 at 20% are 238,20.
  const hotel = (version: number, more: Partial<UpdateExpense> = {}): UpdateExpense => ({
    version,
    kind: 'invoice',
    supplierName: 'Хотел Рила АД',
    supplierEik: '175074752',
    supplierVatNumber: 'BG175074752',
    supplierCountry: 'BG',
    supplierIban: null,
    supplierStreet: null,
    supplierStreetNumber: null,
    supplierCity: null,
    supplierPostalCode: null,
    supplierRegion: null,
    recipientName: null,
    recipientEik: null,
    recipientVatNumber: null,
    number: '0000004512',
    issueDate: '2026-12-10',
    taxEventDate: '2026-12-10',
    receivedDate: '2026-12-17',
    dueDate: null,
    description: 'Хотел',
    correctedNumber: null,
    correctedIssueDate: null,
    currency: 'EUR',
    lines: [
      { vatTreatmentId: t9, netCents: 18000, vatCents: 1620 },
      { vatTreatmentId: t20, netCents: 3500, vatCents: 700 },
    ],
    grossCents: 23820,
    ...more,
  });
  // What is flagged besides the note of the scanner without a key, which every expense of this test has.
  const flagged = (expense: Expense) => expense.problems.filter((p) => p.text !== 'Сканирането не е включено. Попълни разхода на ръка.').map((p) => [p.severity, p.field, p.text]);

  beforeAll(async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('The checks against the database ask no network')));
    const failures: string[] = [];
    const migrated = await runMigrations(OWNER_URL, { log: () => undefined, warn: () => undefined, error: (message: string) => failures.push(message) });
    expect(failures).toEqual([]);
    expect(migrated).toBe(true);

    owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    db = new Database(API_URL, 4);
    jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    await jobs.start();
    const files = new FilesService(db, clock, new MemoryStorage());
    vies = new FakeVies();
    expenses = new ExpensesService(db, clock, jobs, files, new OffScanner(), vies, new CounterpartiesService(db, clock, vies), new FxService(db, clock));
    documents = new DocumentsService(db, clock, new FxService(db, clock));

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

    const treatments = (await documents.listVatTreatments(YOAN, futureX, { documentKind: 'invoice', date: '2026-12-17', direction: 'expense' })).items;
    expect(treatments.map((t) => [t.title, t.vatRateBp])).toEqual([['20%', 2000], ['9%', 900], ['0%', 0], ['Обратно начисляване', null], ['Без ДДС', null]]);
    t20 = treatments[0]?.id ?? '';
    t9 = treatments[1]?.id ?? '';
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await jobs?.stop();
    await db?.onModuleDestroy();
    await owner?.end();
  });

  test('the hotel with two rates is typed and kept as typed; with a VAT of 1,00 for 7,00 it has an error and a warning, and the block counts them', async () => {
    const id = await uploaded(futureX, 'Хотел Рила');
    const empty = await expenses.get(YOAN, futureX, id, ORIGIN);
    expect([empty.status, empty.version, empty.pages.length, empty.receivedDate]).toEqual(['awaiting_confirmation', 2, 1, '2026-12-17']);
    expect(flagged(empty).map(([severity, field]) => [severity, field])).toEqual([['error', 'supplierName'], ['error', 'supplierCountry'], ['error', 'kind'], ['error', 'number'], ['error', 'issueDate'], ['error', 'currency'], ['error', 'lines'], ['error', 'gross']]);

    const saved = await expenses.update(YOAN, futureX, id, hotel(empty.version), ORIGIN);
    expect(saved.version).toBe(empty.version + 1);
    expect(flagged(saved)).toEqual([]);
    expect(saved).toMatchObject({ ...hotel(0), version: saved.version });

    // 180,00 + 35,00 = 215,00 and 16,20 + 7,00 = 23,20: the base and the VAT of the document are the sums of its lines.
    expect((await owner.query('select net_cents::int as net, vat_cents::int as vat, gross_cents::int as gross, description, counterparty_snapshot from app.documents where id = $1', [id])).rows).toEqual([
      { net: 21500, vat: 2320, gross: 23820, description: 'Хотел', counterparty_snapshot: { name: 'Хотел Рила АД', eik: '175074752', vatNumber: 'BG175074752', country: 'BG', street: null, streetNumber: null, city: null, postalCode: null, region: null } },
    ]);
    // The lines by rate are rows of document_vat_totals, in the order of the form, with no sums in euro yet.
    expect((await owner.query('select vat_treatment_id::text as t, rate_bp, net_cents::int as net, vat_cents::int as vat, net_eur_cents as eur from app.document_vat_totals where document_id = $1 order by id', [id])).rows).toEqual([
      { t: t9, rate_bp: 900, net: 18000, vat: 1620, eur: null },
      { t: t20, rate_bp: 2000, net: 3500, vat: 700, eur: null },
    ]);

    const wrong = await expenses.update(YOAN, futureX, id, hotel(saved.version, { lines: [{ vatTreatmentId: t9, netCents: 18000, vatCents: 1620 }, { vatTreatmentId: t20, netCents: 3500, vatCents: 100 }] }), ORIGIN);
    expect(flagged(wrong)).toEqual([
      ['error', 'gross', 'Основите и ДДС по редовете дават 232,20 €, а общото в документа е 238,20 €. Провери сумите по ставка.'],
      ['warning', 'line-1-vat', 'ДДС 1,00 € не е 20% от основата 35,00 €: по ставката е 7,00 €.'],
    ]);
    // The block of „За проверка“ counts the same: the error, the warning of the line and the note of the scanner.
    const block = (await expenses.pending(YOAN, futureX, ORIGIN)).items.find((item) => item.id === id);
    expect([block?.supplierName, block?.number, block?.grossCents, block?.errorCount, block?.warningCount]).toEqual(['Хотел Рила АД', '0000004512', 23820, 1, 2]);
  });

  test('two people change at the same time: the second gets a refusal for the version, with the expense as it is now', async () => {
    const id = await uploaded(futureX, 'Вивател');
    const read = await expenses.get(YOAN, futureX, id, ORIGIN);
    await expenses.update(YOAN, futureX, id, hotel(read.version, { supplierName: 'Вивател ЕАД', supplierEik: null, supplierVatNumber: null, number: '0000000771' }), ORIGIN);
    const late = await refusalOf(expenses.update(YOAN, futureX, id, hotel(read.version, { description: 'Телефон' }), ORIGIN));
    expect(late).toMatchObject({ code: 'VERSION_CONFLICT', status: 409, message: 'Разходът е променен от друг. Виж текущите данни и опитай пак.', details: { current: { version: read.version + 1, supplierName: 'Вивател ЕАД', description: 'Хотел' } } });
  });

  test('an empty number and a date in 2028 are errors; a short number of a Bulgarian supplier is a warning that „Вярно е“ takes off for good; no IBAN and no due date flag nothing', async () => {
    const id = await uploaded(futureX, 'Жълти таксита');
    const read = await expenses.get(YOAN, futureX, id, ORIGIN);
    const taxi = { supplierName: 'Жълти таксита ООД', supplierEik: null, supplierVatNumber: null };
    const wrong = await expenses.update(YOAN, futureX, id, hotel(read.version, { ...taxi, number: null, issueDate: '2028-12-17' }), ORIGIN);
    expect(flagged(wrong)).toEqual([
      ['error', 'number', 'Липсва номерът на документа'],
      ['error', 'issueDate', 'Датата на издаване 17.12.2028 е в бъдещето. Провери годината.'],
    ]);

    const short = await expenses.update(YOAN, futureX, id, hotel(wrong.version, { ...taxi, number: '771' }), ORIGIN);
    expect(flagged(short)).toEqual([['warning', 'number', 'Номерът на фактура от български доставчик е десет цифри, а този е „771“. Провери го по снимката.']]);
    const warning = short.problems.find((p) => p.field === 'number');
    const dismissed = await expenses.dismiss(YOAN, futureX, id, { version: short.version, problemId: warning?.id ?? '' }, ORIGIN);
    expect(flagged(dismissed)).toEqual([]);
    expect(flagged(await expenses.get(YOAN, futureX, id, ORIGIN))).toEqual([]);

    // A number of a foreign supplier is taken as printed.
    const foreign = await expenses.update(YOAN, futureX, id, hotel(dismissed.version, { supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: 'EU372008134', supplierCountry: 'US', number: 'INV-2026-1187' }), ORIGIN);
    expect(flagged(foreign)).toEqual([]);
    expect(foreign.supplierCheck).toEqual({ tone: 'muted', text: 'Доставчик извън ЕС: няма проверка във VIES. Ще се добави като контрагент при потвърждението.', counterpartyId: null });
  });

  test('a change of the ЕИК asks VIES again; a silent VIES is a warning, not an error; nothing is written into the counterparties', async () => {
    const id = await uploaded(futureX, 'Под липите');
    const read = await expenses.get(YOAN, futureX, id, ORIGIN);
    vies.asked = [];
    vies.answer = { status: 'found', name: 'ХОТЕЛ РИЛА АД', address: null };
    const first = await expenses.update(YOAN, futureX, id, hotel(read.version, { number: '0000002318' }), ORIGIN);
    expect(vies.asked).toEqual(['BG175074752']);
    expect(first.supplierCheck).toEqual({ tone: 'ok', text: 'Намерен във VIES: ХОТЕЛ РИЛА АД. Ще се добави като контрагент при потвърждението.', counterpartyId: null });

    // Another field: VIES is not asked.
    const second = await expenses.update(YOAN, futureX, id, hotel(first.version, { number: '0000002318', description: 'Обяд' }), ORIGIN);
    expect(vies.asked).toEqual(['BG175074752']);

    vies.answer = { status: 'unavailable' };
    const third = await expenses.update(YOAN, futureX, id, hotel(second.version, { number: '0000002318', supplierEik: '131071587', supplierVatNumber: 'BG131071587' }), ORIGIN);
    expect(vies.asked).toEqual(['BG175074752', 'BG131071587']);
    expect(flagged(third)).toEqual([['warning', 'supplierEik', 'VIES не отговаря: доставчикът не е проверен. Провери го по снимката.']]);
    expect(third.supplierCheck?.tone).toBe('warning');
    expect((await owner.query('select count(*)::int as n from app.counterparties where company_id = $1', [futureX])).rows).toEqual([{ n: 0 }]);
  });

  test('a second expense of the same supplier and number is an error only a rejection fixes; a recipient that is another company is an error a person may correct', async () => {
    vies.answer = { status: 'found', name: null, address: null };
    const firstId = await uploaded(futureX, 'Офис Маркет 1');
    const first = await expenses.get(YOAN, futureX, firstId, ORIGIN);
    const office = { supplierName: 'Офис Маркет ООД', supplierEik: '131071587', supplierVatNumber: null, number: '0000009001' };
    expect(flagged(await expenses.update(YOAN, futureX, firstId, hotel(first.version, office), ORIGIN))).toEqual([]);

    // Uploaded a minute later: of two expenses with the same number the later one is the duplicate.
    clock.at = new Date('2026-12-17T10:01:00Z');
    const secondId = await uploaded(futureX, 'Офис Маркет 2');
    const second = await expenses.update(YOAN, futureX, secondId, hotel((await expenses.get(YOAN, futureX, secondId, ORIGIN)).version, office), ORIGIN);
    expect(second.problems.filter((p) => p.rejectOnly === true)).toEqual([
      { id: 'duplicate:number', field: 'number', severity: 'error', text: 'Фирмата вече има разход от този доставчик с номер 0000009001. Разходът може само да се отхвърли.', fields: ['number'], rejectOnly: true, expenseId: firstId },
    ]);
    // The first one is not the duplicate.
    expect(flagged(await expenses.get(YOAN, futureX, firstId, ORIGIN))).toEqual([]);

    // The document prints another recipient (the side of the own company): an error at its ЕИК that a person may
    // correct, not one only a rejection fixes.
    const named = await expenses.update(YOAN, futureX, firstId, hotel((await expenses.get(YOAN, futureX, firstId, ORIGIN)).version, { ...office, recipientName: 'Дими Консулт ООД', recipientEik: '131071587' }), ORIGIN);
    expect(named.problems.filter((p) => p.severity === 'error')).toEqual([
      {
        id: 'recipient:recipientEik', field: 'recipientEik', severity: 'error', fields: ['recipientName', 'recipientEik', 'recipientVatNumber'],
        text: 'Получателят в документа е „Дими Консулт ООД“, ЕИК 131071587, а не тази фирма. Ако сканирането го е прочело грешно, поправи го по снимката. Ако документът е за друга фирма, отхвърли разхода или го премести във „Дими Консулт ООД“.',
      },
    ]);
    expect((await owner.query('select issuer_snapshot as recipient from app.documents where id = $1', [firstId])).rows).toEqual([{ recipient: { name: 'Дими Консулт ООД', eik: '131071587', vatNumber: null } }]);
  });

  test('an expense of another company is the same refusal as one that does not exist, to read and to change; a person without an access finds nothing', async () => {
    const id = await uploaded(futureX, 'Петрол Трейд');
    const version = (await expenses.get(YOAN, futureX, id, ORIGIN)).version;
    const missing = await refusalOf(expenses.get(YOAN, dimiConsult, randomUUID(), ORIGIN));
    expect(missing).toMatchObject({ code: 'NOT_FOUND', status: 404, message: 'Няма такъв разход' });
    expect(await refusalOf(expenses.get(YOAN, dimiConsult, id, ORIGIN))).toEqual(missing);
    expect(await refusalOf(expenses.update(YOAN, dimiConsult, id, hotel(version), ORIGIN))).toEqual(missing);
    expect(await refusalOf(expenses.dismiss(YOAN, dimiConsult, id, { version, problemId: 'x' }, ORIGIN))).toEqual(missing);
    await expect(expenses.get(IVA, futureX, id, ORIGIN)).rejects.toThrow();
    expect((await expenses.get(YOAN, futureX, id, ORIGIN)).version).toBe(version);
  });

  test('a sale is not kept without its sums: only an expense waits for them', async () => {
    const id = await uploaded(futureX, 'Продажба');
    const insert = owner.query(
      `insert into app.documents (id, created_at, created_by, updated_at, company_id, direction, kind, status, source, totals_source, number, net_cents, vat_cents, gross_cents)
       select gen_random_uuid(), created_at, created_by, updated_at, company_id, 'sale', 'invoice', 'draft', 'issued', 'lines', '9999999999', null, null, null
         from app.documents where id = $1`,
      [id],
    );
    await expect(insert).rejects.toMatchObject({ constraint: 'documents_sale_sums_check' });
  });
});
