// The confirmation of an expense against a real database, as the check of the issuing: a file is uploaded, its form is
// typed and corrected, and the expense is confirmed. What is kept is read back: the lines by rate with their sums in
// euro, the snapshot of the two sides, the new counterparty; the table „Потвърдени“ with the sums of its months; and
// another company sees nothing. The world is the one of the prototype: „Фючър Екс ЕООД“, „Хотел Рила“ with two rates,
// Cloudbase in dollars, a credit note of „Вивател“. The rates of the ECB are written into app.fx_rates here; VIES is a
// fake; no network is asked.
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Client } from 'pg';
import { type UpdateExpense, type UploadedExpense, createCompanySchema, updateCounterpartySchema } from '@invoicely/shared';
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

describe.runIf(HAS_DATABASE)('the confirmation of an expense and the table „Потвърдени“', () => {
  let owner: Client;
  let db: Database;
  let jobs: Jobs;
  let expenses: ExpensesService;
  let counterparties: CounterpartiesService;
  let futureX: string;
  let dimiConsult: string;
  let t9: string;
  let t20: string;
  let reverse: string;
  const clock = new SetClock();
  const ORIGIN = 'http://api.test';
  const ids: Record<string, string> = {};

  // The form of „Хотел Рила“: 180,00 + 16,20 at 9% and 35,00 + 7,00 at 20% are 238,20.
  const hotel = (version: number, more: Partial<UpdateExpense> = {}): UpdateExpense => ({
    version,
    kind: 'invoice',
    supplierName: 'Хотел Рила АД',
    supplierEik: '175074752',
    supplierVatNumber: 'BG175074752',
    supplierCountry: 'BG',
    supplierIban: 'BG80 BNBG 9661 1020 3456 78',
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
  // An uploaded file whose scan is over, a minute after the one before it, with its form typed.
  const typed = async (title: string, form: Partial<UpdateExpense>) => {
    clock.at = new Date(clock.at.getTime() + 60_000);
    const { expenseId } = (await expenses.upload(YOAN, futureX, { bytes: await pdf(title), originalName: `${title}.pdf` }, randomUUID())) as UploadedExpense;
    await expenses.scan({ companyId: futureX, documentId: expenseId }, false);
    const read = await expenses.get(YOAN, futureX, expenseId, ORIGIN);
    return expenses.update(YOAN, futureX, expenseId, hotel(read.version, form), ORIGIN);
  };
  const errorsOf = (expense: { problems: readonly { severity: string; field: string | null; text: string }[] }) => expense.problems.filter((p) => p.severity === 'error').map((p) => [p.field, p.text]);
  const kept = async (id: string) =>
    (
      await owner.query(
        `select status, ever_confirmed as ever, counterparty_id::text as counterparty, counterparty_snapshot as supplier, issuer_snapshot as recipient, currency,
                gross_cents::int as gross, net_eur_cents::int as "netEur", vat_eur_cents::int as "vatEur", gross_eur_cents::int as "grossEur", fx_rate::text as rate,
                fx_rate_date::text as "rateDate", fx_rate_source as "rateSource"
           from app.documents where id = $1`,
        [id],
      )
    ).rows[0];
  const keptLines = async (id: string) =>
    (await owner.query('select vat_treatment_id::text as t, net_cents::int as net, vat_cents::int as vat, net_eur_cents::int as "netEur", vat_eur_cents::int as "vatEur" from app.document_vat_totals where document_id = $1 order by id', [id])).rows;
  const counterpartiesOf = async (companyId: string) =>
    (await owner.query('select id::text as id, name, eik, vat_number as vat, registration_number as reg, country, id_type as "idType" from app.counterparties where company_id = $1 order by created_at, id', [companyId])).rows;

  beforeAll(async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('The checks against the database ask no network')));
    const failures: string[] = [];
    const migrated = await runMigrations(OWNER_URL, { log: () => undefined, warn: () => undefined, error: (message: string) => failures.push(message) });
    expect(failures).toEqual([]);
    expect(migrated).toBe(true);

    owner = new Client({ connectionString: OWNER_URL });
    await owner.connect();
    // 1,0842 USD for a euro on 10.12.2026; the rate of 16.12 says the table holds everything published up to then. The
    // Swiss franc has no rate here.
    await owner.query(
      `insert into app.fx_rates (currency, rate_date, rate, source, created_at)
       values ('USD', '2026-12-10', 1.0842, 'ecb', now()), ('USD', '2026-12-16', 1.0801, 'ecb', now())
       on conflict (currency, rate_date, source) do update set rate = excluded.rate`,
    );
    db = new Database(API_URL, 4);
    jobs = new Jobs({ databaseUrl: API_URL, enabled: false }, db, clock);
    await jobs.start();
    const files = new FilesService(db, clock, new MemoryStorage());
    const vies = new FakeVies();
    counterparties = new CounterpartiesService(db, clock, vies);
    expenses = new ExpensesService(db, clock, jobs, files, new OffScanner(), vies, counterparties, new FxService(db, clock));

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

    const treatments = (await new DocumentsService(db, clock, new FxService(db, clock)).listVatTreatments(YOAN, futureX, { documentKind: 'invoice', date: '2026-12-17', direction: 'expense' })).items;
    t20 = treatments[0]?.id ?? '';
    t9 = treatments[1]?.id ?? '';
    reverse = treatments[3]?.id ?? '';
  }, 60_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await jobs?.stop();
    await db?.onModuleDestroy();
    await owner?.end();
  });

  test('the hotel: an error stops the confirmation; corrected, it is confirmed with its lines by rate in euro, the snapshot of its sides and a new counterparty', async () => {
    // Typed with a VAT of 1,00 for 7,00: the sums do not give the total.
    const wrong = await typed('Хотел Рила', { lines: [{ vatTreatmentId: t9, netCents: 18000, vatCents: 1620 }, { vatTreatmentId: t20, netCents: 3500, vatCents: 100 }] });
    ids['hotel'] = wrong.id;
    const text = 'Основите и ДДС по редовете дават 232,20 €, а общото в документа е 238,20 €. Провери сумите по ставка.';
    expect(errorsOf(wrong)).toEqual([['gross', text]]);
    expect(await refusalOf(expenses.confirm(YOAN, futureX, wrong.id, { version: wrong.version }, ORIGIN))).toMatchObject({
      code: 'EXPENSE_HAS_ERRORS', status: 409, message: `Разходът не се потвърждава, докато има грешка: ${text}`,
    });
    expect(await counterpartiesOf(futureX)).toEqual([]);

    // Corrected. The note of the scanner without a key is a warning, and a warning does not stop it.
    const right = await expenses.update(YOAN, futureX, wrong.id, hotel(wrong.version), ORIGIN);
    expect([errorsOf(right), right.problems.length, right.euro]).toEqual([[], 1, null]);
    // An old version is refused, and nothing is confirmed.
    expect(await refusalOf(expenses.confirm(YOAN, futureX, wrong.id, { version: wrong.version }, ORIGIN))).toMatchObject({ code: 'VERSION_CONFLICT', details: { current: { status: 'awaiting_confirmation' } } });

    const confirmed = await expenses.confirm(YOAN, futureX, wrong.id, { version: right.version }, ORIGIN);
    expect([confirmed.status, confirmed.version, confirmed.supplierName]).toEqual(['confirmed', right.version + 1, 'Хотел Рила АД']);
    const [counterparty] = await counterpartiesOf(futureX);
    expect(await counterpartiesOf(futureX)).toEqual([{ id: counterparty.id, name: 'Хотел Рила АД', eik: '175074752', vat: 'BG175074752', reg: null, country: 'BG', idType: 10 }]);
    expect((await owner.query('select iban from app.counterparty_ibans where counterparty_id = $1', [counterparty.id])).rows).toEqual([{ iban: 'BG80BNBG96611020345678' }]);
    // 180,00 + 35,00 = 215,00 and 16,20 + 7,00 = 23,20: in euro as they are, with no rate.
    expect(await kept(wrong.id)).toEqual({
      status: 'confirmed', ever: true, counterparty: counterparty.id,
      // No part of an address was read or typed.
      supplier: { name: 'Хотел Рила АД', eik: '175074752', vatNumber: 'BG175074752', country: 'BG', street: null, streetNumber: null, city: null, postalCode: null, region: null },
      // Nothing was read of the recipient: the company itself.
      recipient: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' },
      currency: 'EUR', gross: 23820, netEur: 21500, vatEur: 2320, grossEur: 23820, rate: null, rateDate: null, rateSource: null,
    });
    expect(await keptLines(wrong.id)).toEqual([
      { t: t9, net: 18000, vat: 1620, netEur: 18000, vatEur: 1620 },
      { t: t20, net: 3500, vat: 700, netEur: 3500, vatEur: 700 },
    ]);
    expect(await expenses.pending(YOAN, futureX, ORIGIN)).toEqual({ items: [] });

    // A confirmed expense is not changed and not confirmed again.
    expect(await refusalOf(expenses.update(YOAN, futureX, wrong.id, hotel(confirmed.version, { description: 'Нощувка' }), ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
    expect(await refusalOf(expenses.confirm(YOAN, futureX, wrong.id, { version: confirmed.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_NOT_AWAITING_CONFIRMATION' });
  });

  test('a later change of the counterparty does not change the confirmed expense; a second document of the supplier is linked to the same counterparty', async () => {
    const [counterparty] = await counterpartiesOf(futureX);
    const card = await counterparties.get(YOAN, futureX, counterparty.id);
    await counterparties.update(YOAN, futureX, counterparty.id, updateCounterpartySchema.parse({ version: card.version, name: 'Рила Хотелс АД' }));
    expect((await expenses.get(YOAN, futureX, ids['hotel'] ?? '', ORIGIN)).supplierName).toBe('Хотел Рила АД');
    expect((await kept(ids['hotel'] ?? '')).supplier.name).toBe('Хотел Рила АД');

    // A debit note of the hotel from November: 10,00 + 2,00 = 12,00. Its name differs from the counterparty's: a warning.
    const debit = await typed('Хотел Рила известие', { kind: 'debit_note', number: '0000004488', issueDate: '2026-11-28', taxEventDate: '2026-11-28', correctedNumber: '0000004400', lines: [{ vatTreatmentId: t20, netCents: 1000, vatCents: 200 }], grossCents: 1200 });
    ids['debit'] = debit.id;
    expect(debit.supplierCheck?.counterpartyId).toBe(counterparty.id);
    expect(debit.problems.map((p) => p.text)).toContain('Контрагентът с този номер е записан като „Рила Хотелс АД“. Провери името по снимката.');
    await expenses.confirm(YOAN, futureX, debit.id, { version: debit.version }, ORIGIN);
    expect((await kept(debit.id)).counterparty).toBe(counterparty.id);
    expect((await counterpartiesOf(futureX)).map((c) => c.name)).toEqual(['Рила Хотелс АД']);
  });

  test('Cloudbase: 240,00 USD at 1,0842 are 221,36 €, with the rate and its date, before the confirmation and kept after it; without a rate it is not confirmed', async () => {
    const cloudbase = { supplierName: 'Cloudbase Inc.', supplierEik: null, supplierVatNumber: 'EU372008134', supplierCountry: 'US', supplierIban: null, number: 'INV-2026-1187', description: 'Хостинг', lines: [{ vatTreatmentId: reverse, netCents: 24000, vatCents: 0 }], grossCents: 24000 };
    // In Swiss francs, which have no rate here: an error, and no sum in euro.
    const francs = await typed('Cloudbase', { ...cloudbase, currency: 'CHF' });
    ids['cloudbase'] = francs.id;
    expect([errorsOf(francs), francs.euro]).toEqual([
      [['currency', 'Няма курс на ЕЦБ за CHF за 10.12.2026: сумите в евро не могат да се сметнат. Провери валутата и датата на данъчното събитие.']],
      null,
    ]);
    expect(await refusalOf(expenses.confirm(YOAN, futureX, francs.id, { version: francs.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_HAS_ERRORS' });

    // In dollars: 240,00 / 1,0842 = 221,3613…
    const dollars = await expenses.update(YOAN, futureX, francs.id, hotel(francs.version, { ...cloudbase, currency: 'USD' }), ORIGIN);
    expect([errorsOf(dollars), dollars.euro]).toEqual([[], { grossEurCents: 22136, rate: '1.084200', rateDate: '2026-12-10', fixed: false }]);
    const confirmed = await expenses.confirm(YOAN, futureX, francs.id, { version: dollars.version }, ORIGIN);
    expect(confirmed.euro).toEqual({ grossEurCents: 22136, rate: '1.084200', rateDate: '2026-12-10', fixed: false });
    expect(await kept(francs.id)).toMatchObject({ status: 'confirmed', currency: 'USD', gross: 24000, netEur: 22136, vatEur: 0, grossEur: 22136, rate: '1.084200', rateDate: '2026-12-10', rateSource: 'ecb' });
    expect(await keptLines(francs.id)).toEqual([{ t: reverse, net: 24000, vat: 0, netEur: 22136, vatEur: 0 }]);
    // A company outside the EU keeps its number as a registration number.
    expect((await counterpartiesOf(futureX)).at(-1)).toMatchObject({ name: 'Cloudbase Inc.', eik: null, vat: null, reg: 'EU372008134', country: 'US', idType: 12 });

    // A second invoice of Cloudbase is linked to it by that number: no second counterparty.
    const next = await typed('Cloudbase 2', { ...cloudbase, currency: 'USD', number: 'INV-2026-1188' });
    expect(next.supplierCheck?.counterpartyId).toBe((await kept(francs.id)).counterparty);
  });

  test('a second expense with the same supplier and number is not confirmed', async () => {
    const twice = await typed('Хотел Рила пак', {});
    expect(errorsOf(twice)).toEqual([['number', 'Фирмата вече има разход от този доставчик с номер 0000004512. Разходът може само да се отхвърли.']]);
    expect(await refusalOf(expenses.confirm(YOAN, futureX, twice.id, { version: twice.version }, ORIGIN))).toMatchObject({ code: 'EXPENSE_HAS_ERRORS' });
    expect((await kept(twice.id)).status).toBe('awaiting_confirmation');
  });

  test('the table by months: the sum of a month is in euro, with the expense in dollars by its rate and less the credit note, and right before all rows are read', async () => {
    // A credit note of „Вивател“ for 50,00 €: 41,67 + 8,33. The supplier has no number: a counterparty by its name.
    const credit = await typed('Вивател', { kind: 'credit_note', supplierName: 'Вивател ЕАД', supplierEik: null, supplierVatNumber: null, supplierIban: null, number: '0000771204', issueDate: '2026-12-03', taxEventDate: '2026-12-03', correctedNumber: '0000771100', description: 'Телефон', lines: [{ vatTreatmentId: t20, netCents: 4167, vatCents: 833 }], grossCents: 5000 });
    await expenses.confirm(YOAN, futureX, credit.id, { version: credit.version }, ORIGIN);

    // December: 238,20 + 221,36 - 50,00 = 409,56 €. November: the debit note, 12,00 €. What still waits is in no sum.
    const all = await expenses.confirmed(YOAN, futureX, {});
    expect(all.items.map((row) => [row.supplierName, row.number, row.issueDate, row.currency, row.grossCents])).toEqual([
      ['Cloudbase Inc.', 'INV-2026-1187', '2026-12-10', 'USD', 24000],
      ['Хотел Рила АД', '0000004512', '2026-12-10', 'EUR', 23820],
      ['Вивател ЕАД', '0000771204', '2026-12-03', 'EUR', -5000],
      ['Хотел Рила АД', '0000004488', '2026-11-28', 'EUR', 1200],
    ]);
    expect([all.months, all.nextCursor]).toEqual([[{ month: '2026-12', confirmedEurCents: 40956 }, { month: '2026-11', confirmedEurCents: 1200 }], null]);

    // By pages of one row: the first page has only Cloudbase, and the sum of the whole December.
    const first = await expenses.confirmed(YOAN, futureX, {}, 1);
    expect([first.items.map((row) => row.supplierName), first.months]).toEqual([['Cloudbase Inc.'], [{ month: '2026-12', confirmedEurCents: 40956 }]]);
    const rest: (string | null)[] = [];
    for (let cursor = first.nextCursor; cursor !== null; ) {
      const page = await expenses.confirmed(YOAN, futureX, { cursor }, 1);
      rest.push(...page.items.map((row) => row.number));
      cursor = page.nextCursor;
    }
    expect(rest).toEqual(['0000004512', '0000771204', '0000004488']);
    expect(await refusalOf(expenses.confirmed(YOAN, futureX, { cursor: 'x' }))).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('a document in leva from 17.12.2025: 2 538,00 лв. are 1 297,66 € by the fixed rate 1,95583, with no rate of the ECB in the table; a sale is kept only with its kind and currency', async () => {
    // app.fx_rates has no BGN: the lev is never looked up there.
    expect((await owner.query("select count(*)::int as n from app.fx_rates where currency = 'BGN'")).rows).toEqual([{ n: 0 }]);
    const leva = await typed('Електро Сервиз', {
      supplierName: 'Електро Сервиз ЕООД', supplierEik: null, supplierVatNumber: null, supplierIban: null, number: '0000000917',
      issueDate: '2025-12-17', taxEventDate: '2025-12-17', description: 'Ремонт', currency: 'BGN',
      lines: [{ vatTreatmentId: t20, netCents: 211500, vatCents: 42300 }], grossCents: 253800,
    });
    ids['leva'] = leva.id;
    // 2 115,00 / 1,95583 = 1 081,38 and 423,00 / 1,95583 = 216,28: by the line, then summed.
    expect([errorsOf(leva), leva.euro]).toEqual([[], { grossEurCents: 129766, rate: '1.95583', rateDate: '2025-12-17', fixed: true }]);
    const confirmed = await expenses.confirm(YOAN, futureX, leva.id, { version: leva.version }, ORIGIN);
    expect(confirmed.euro).toMatchObject({ grossEurCents: 129766, rateDate: '2025-12-17', fixed: true });
    expect(await kept(leva.id)).toMatchObject({ status: 'confirmed', currency: 'BGN', gross: 253800, netEur: 108138, vatEur: 21628, grossEur: 129766, rate: '1.955830', rateDate: '2025-12-17', rateSource: 'fixed' });
    expect(await keptLines(leva.id)).toEqual([{ t: t20, net: 211500, vat: 42300, netEur: 108138, vatEur: 21628 }]);

    // A sale is never without a kind or a currency, whatever its status: the database refuses it.
    const sale = (kind: string | null, currency: string | null) =>
      owner.query(
        `insert into app.documents (id, company_id, created_by, direction, kind, status, currency, source, totals_source)
         values (gen_random_uuid(), $1, $2, 'sale', $3, 'draft', $4, 'import', 'lines')`,
        [futureX, YOAN.id, kind, currency],
      );
    await expect(sale(null, 'EUR')).rejects.toThrow(/documents_kind_currency_check/);
    await expect(sale('invoice', null)).rejects.toThrow(/documents_kind_currency_check/);
  });

  test('another company sees nothing: no row of the table, no expense to read or to confirm, no counterparty; a person without an access finds nothing', async () => {
    expect(await expenses.confirmed(YOAN, dimiConsult, {})).toEqual({ items: [], nextCursor: null, months: [] });
    const id = ids['hotel'] ?? '';
    const missing = await refusalOf(expenses.get(YOAN, dimiConsult, randomUUID(), ORIGIN));
    expect(missing).toMatchObject({ code: 'NOT_FOUND', status: 404, message: 'Няма такъв разход' });
    expect(await refusalOf(expenses.get(YOAN, dimiConsult, id, ORIGIN))).toEqual(missing);
    expect(await refusalOf(expenses.confirm(YOAN, dimiConsult, id, { version: 1 }, ORIGIN))).toEqual(missing);
    expect(await counterpartiesOf(dimiConsult)).toEqual([]);
    // The guard of the route refuses her; under it the database shows her no row.
    expect(await expenses.confirmed(IVA, futureX, {})).toEqual({ items: [], nextCursor: null, months: [] });
    await expect(expenses.confirm(IVA, futureX, id, { version: 1 }, ORIGIN)).rejects.toThrow();
  });

  test('an invoice of 17.12.2025 received now: the five rates of an expense are in force on its date, and it is confirmed with its 9% and 20%', async () => {
    const of2025 = (await new DocumentsService(db, clock, new FxService(db, clock)).listVatTreatments(YOAN, futureX, { documentKind: 'invoice', date: '2025-12-17', direction: 'expense' })).items;
    expect(of2025.map((treatment) => treatment.title)).toEqual(['20%', '9%', '0%', 'Обратно начисляване', 'Без ДДС']);
    // Before 01.01.2025 there is none: no rate is guessed for a date the reference does not cover.
    expect((await new DocumentsService(db, clock, new FxService(db, clock)).listVatTreatments(YOAN, futureX, { documentKind: 'invoice', date: '2024-12-31', direction: 'expense' })).items).toEqual([]);

    const old = await typed('Хотел Рила 2025', {
      number: '0000003990', issueDate: '2025-12-17', taxEventDate: '2025-12-17',
      lines: [{ vatTreatmentId: of2025[1]?.id ?? '', netCents: 18000, vatCents: 1620 }, { vatTreatmentId: of2025[0]?.id ?? '', netCents: 3500, vatCents: 700 }],
    });
    expect(errorsOf(old)).toEqual([]);
    const confirmed = await expenses.confirm(YOAN, futureX, old.id, { version: old.version }, ORIGIN);
    expect([confirmed.status, confirmed.lines.map((line) => [line.vatTreatmentId, line.netCents, line.vatCents])]).toEqual([
      'confirmed',
      [[of2025[1]?.id, 18000, 1620], [of2025[0]?.id, 3500, 700]],
    ]);
  });
});
