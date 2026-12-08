// INV-162 "API: поредиците и началният номер": one test per criterion against the local stack (the api of the PR,
// Supabase Auth, the database). No browser: the screen is INV-161, the wiring and the scenario S-33 are INV-163. Every
// answer passes the schema of its route of packages/shared (`expectContract`). The contract these tests assume is at
// the top of e2e/support/sequences.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../support/test';
import { apiNow } from '../support/clock';
import { isLocal, repoRoot } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { errorOf, expectContract, inCompanyTx, loggableCompanyOwner } from '../support/counterparties';
import {
  bgDay, expectAppError, getSequences, invoicingService, issuedNumbersOf, KINDS, patchStartNumber, seedExternalNumber,
  SEQ, sequenceOf, sequenceRowsOf, sequencesOf, setStartNumber, UNSET,
} from '../support/sequences';
import * as invoicingQueries from '../../apps/api/src/modules/invoicing/invoicing.queries.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string; fullName: string; workspaceName: string }>;

// Мария with Фирма А ЕООД and Фирма Б ООД, new: no sequence has a row.
async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, k.workspaceId, FIRMA_B);
  return { ...k, token, companyId, firmaB };
}

// A promise and the function that settles it, to hold a transaction open until the test lets it go.
function gate<T = void>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

test('К1: GET /sequences of a new company gives invoice, protocol_117 and sales_report in this order, none set, with the suggestion 0000000001; no row appears', async ({ kantora }) => {
  const m = await maria(kantora);
  const r = await getSequences(m.token, m.companyId);
  expect(r.status).toBe(200);
  expectContract('listSequences', r);
  // К1. The version is 1, not the 0 of the task: the schema of the contract (INV-160) starts versions at 1.
  expect(sequencesOf(r)).toEqual(KINDS.map((kind) => ({ kind, ...UNSET, version: 1 })));
  expect((r.body as { nextCursor: unknown }).nextCursor).toBeNull();
  expect(await sequenceRowsOf(m.companyId)).toEqual([]); // К1: "в базата не се появява ред"
});

test('К2: PATCH /sequences/invoice with "150" answers nextNumber 0000000150, lastNumber null, no suggestion and startNumberSetAt; last_number is 149', async ({ kantora }) => {
  const m = await maria(kantora);
  const now = await apiNow();
  const { version } = await sequenceOf(m.token, m.companyId, 'invoice');
  const r = await patchStartNumber(m.token, m.companyId, 'invoice', { startNumber: '150', version });
  expect(r.status).toBe(200);
  expectContract('setSequenceStartNumber', r);
  expect(r.body).toMatchObject({ kind: 'invoice', nextNumber: '0000000150', lastNumber: null, suggestedStartNumber: null }); // К2
  const setAt = (r.body as { startNumberSetAt: string | null }).startNumberSetAt;
  expect(setAt).not.toBeNull(); // К2: "попълнено startNumberSetAt"
  expect(Math.abs(Date.parse(setAt ?? '') - now.getTime())).toBeLessThan(60_000); // the time of the api's clock
  const rows = await sequenceRowsOf(m.companyId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ kind: 'invoice', lastNumber: 149, width: 10 }); // К2: "в базата last_number е 149"
  expect(rows[0]?.startNumberSetAt?.toISOString()).toBe(new Date(setAt ?? '').toISOString());
  expect(await sequenceOf(m.token, m.companyId, 'invoice')).toEqual(r.body); // the next GET answers the same

  // The leading zeros are not needed, and are allowed (INV-160 К2).
  const zeros = await setStartNumber(m.token, m.companyId, 'protocol_117', '0000000029');
  expect(zeros.nextNumber).toBe('0000000029');

  // A version the client did not see is 409 VERSION_CONFLICT with the sequence as it is (ADR-002 §8 "Версия").
  const stale = await patchStartNumber(m.token, m.firmaB, 'invoice', { startNumber: '150', version: 7 });
  expect(stale.status).toBe(409);
  expectContract('setSequenceStartNumber', stale);
  expect(errorOf(stale)).toMatchObject({ code: 'VERSION_CONFLICT', details: { current: { kind: 'invoice', ...UNSET, version: 1 } } });
  expect(await sequenceRowsOf(m.firmaB)).toEqual([]);
});

test('К3: a second PATCH for the same sequence is 409 START_NUMBER_ALREADY_SET with the day it was set; of two requests at once one sets the number', async ({ kantora }) => {
  const m = await maria(kantora);
  const first = await setStartNumber(m.token, m.companyId, 'invoice', '150');
  const day = bgDay(first.startNumberSetAt ?? '');
  expect(day).toBe(bgDay((await apiNow()).toISOString())); // "датата е тази на задаването": today of the stack
  for (const version of [1, first.version]) {
    const again = await patchStartNumber(m.token, m.companyId, 'invoice', { startNumber: '200', version });
    expect(again.status).toBe(409); // К3
    expectContract('setSequenceStartNumber', again);
    expect(errorOf(again)).toMatchObject({ code: 'START_NUMBER_ALREADY_SET', message: SEQ.alreadySet(day) }); // К3
  }
  expect(await sequenceOf(m.token, m.companyId, 'invoice')).toEqual(first); // the number is not changed

  // К3: "Две едновременни заявки задават номера веднъж; втората получава 409."
  const both = await Promise.all([
    patchStartNumber(m.token, m.firmaB, 'invoice', { startNumber: '300', version: 1 }),
    patchStartNumber(m.token, m.firmaB, 'invoice', { startNumber: '400', version: 1 }),
  ]);
  expect(both.map((b) => b.status).sort()).toEqual([200, 409]);
  const lost = both.find((b) => b.status === 409);
  expect(errorOf(lost ?? both[0]).code).toBe('START_NUMBER_ALREADY_SET');
  const won = both.find((b) => b.status === 200)?.body as { nextNumber: string };
  const rows = await sequenceRowsOf(m.firmaB);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.lastNumber).toBe(Number(won.nextNumber) - 1);
});

test('К4: with the number 151 known to the sequence a start number of 151 or 100 is 422 START_NUMBER_TOO_LOW, and the suggestion is 0000000152', async ({ kantora }) => {
  const m = await maria(kantora);
  await seedExternalNumber(m.companyId, m.userId, 'invoice', 151);
  const before = await getSequences(m.token, m.companyId);
  expectContract('listSequences', before);
  const invoice = sequencesOf(before).find((s) => s.kind === 'invoice');
  expect(invoice).toMatchObject({ startNumberSetAt: null, nextNumber: null, suggestedStartNumber: '0000000152' }); // К4
  expect(sequencesOf(before).find((s) => s.kind === 'protocol_117')).toMatchObject(UNSET); // the other sequence knows no number

  for (const startNumber of ['151', '100']) {
    const r = await patchStartNumber(m.token, m.companyId, 'invoice', { startNumber, version: invoice?.version });
    expect(r.status).toBe(422); // К4
    expectContract('setSequenceStartNumber', r);
    expect(errorOf(r)).toMatchObject({ code: 'START_NUMBER_TOO_LOW', message: SEQ.tooLow('0000000151') }); // К4
  }
  expect((await sequenceRowsOf(m.companyId))[0]?.startNumberSetAt).toBeNull();

  // The largest number of the sequence with its document, for the check of the order of the dates (ADR-009 §7).
  const last = await inCompanyTx(m.userId, m.companyId, async (tx) => ({
    invoice: await invoicingQueries.lastIssued(tx, 'invoice'),
    protocol: await invoicingQueries.lastIssued(tx, 'protocol_117'),
  }));
  expect(last).toEqual({ invoice: { number: '0000000151', documentId: null }, protocol: null });

  // The suggestion itself is accepted (ADR-009 §4: "по-голям от всеки номер в issued_numbers").
  const set = await setStartNumber(m.token, m.companyId, 'invoice', '152');
  expect(set).toMatchObject({ nextNumber: '0000000152', lastNumber: '0000000151', suggestedStartNumber: null });
  expect((await sequenceRowsOf(m.companyId))[0]?.lastNumber).toBe(151);
});

test('К5: a start number "0", "12345678901" or "15а" is 400 VALIDATION_FAILED with the field; a kind outside the list is 400', async ({ kantora }) => {
  const m = await maria(kantora);
  for (const startNumber of ['0', '12345678901', '15а']) {
    const r = await patchStartNumber(m.token, m.companyId, 'invoice', { startNumber, version: 1 });
    expect(r.status, startNumber).toBe(400); // К5
    expectContract('setSequenceStartNumber', r);
    expect(errorOf(r).code).toBe('VALIDATION_FAILED');
    const fields = (errorOf(r).details?.['fields'] ?? []) as { path: string; message: string }[];
    expect(fields).toEqual([expect.objectContaining({ path: 'startNumber', message: SEQ.invalid })]); // К5: "с полето"
  }
  const kind = await patchStartNumber(m.token, m.companyId, 'receipt', { startNumber: '150', version: 1 });
  expect(kind.status).toBe(400); // К5: "kind извън списъка дава 400"
  expectContract('setSequenceStartNumber', kind);
  expect(errorOf(kind).code).toBe('VALIDATION_FAILED');
  expect(await sequenceRowsOf(m.companyId)).toEqual([]);
});

test('К6: the start number of invoice leaves protocol_117 and sales_report of the company and every sequence of Фирма Б not set', async ({ kantora }) => {
  const m = await maria(kantora);
  await setStartNumber(m.token, m.companyId, 'invoice', '150');
  const own = sequencesOf(await getSequences(m.token, m.companyId));
  expect(own.map((s) => [s.kind, s.nextNumber])).toEqual([['invoice', '0000000150'], ['protocol_117', null], ['sales_report', null]]); // К6
  expect(own.slice(1)).toEqual([{ kind: 'protocol_117', ...UNSET, version: 1 }, { kind: 'sales_report', ...UNSET, version: 1 }]);
  const other = await getSequences(m.token, m.firmaB);
  expect(sequencesOf(other)).toEqual(KINDS.map((kind) => ({ kind, ...UNSET, version: 1 }))); // К6: "всички поредици на Фирма Б"
  expect((await sequenceRowsOf(m.companyId)).map((r) => r.kind)).toEqual(['invoice']);
  expect(await sequenceRowsOf(m.firmaB)).toEqual([]);
});

test('К7: takeNumber after the start number 150 gives 0000000150, then 0000000151; without a start number it throws 422 START_NUMBER_REQUIRED', async ({ kantora }) => {
  const m = await maria(kantora);
  await setStartNumber(m.token, m.companyId, 'invoice', '150');
  const invoicing = invoicingService();
  // As the issuing will call it (ADR-009 §2): in its CompanyTx, as app_api under RLS.
  const taken = await inCompanyTx(m.userId, m.companyId, async (tx) => [
    await invoicing.takeNumber(tx, 'invoice'),
    await invoicing.takeNumber(tx, 'invoice'),
  ]);
  expect(taken).toEqual(['0000000150', '0000000151']); // К7
  expect((await sequenceRowsOf(m.companyId))[0]?.lastNumber).toBe(151);

  const sequence = await inCompanyTx(m.userId, m.companyId, (tx) => invoicingQueries.getSequence(tx, 'invoice'));
  expect(sequence).toEqual(await sequenceOf(m.token, m.companyId, 'invoice')); // the same sequence GET /sequences gives
  expect(sequence).toMatchObject({ kind: 'invoice', nextNumber: '0000000152' });

  // К7: "Без начален номер хвърля 422 START_NUMBER_REQUIRED": no row at all, and a row that only knows a number.
  const required = { code: 'START_NUMBER_REQUIRED', status: 422, message: SEQ.required };
  await expectAppError(inCompanyTx(m.userId, m.companyId, (tx) => invoicing.takeNumber(tx, 'protocol_117')), required);
  await seedExternalNumber(m.firmaB, m.userId, 'invoice', 151);
  await expectAppError(inCompanyTx(m.userId, m.firmaB, (tx) => invoicing.takeNumber(tx, 'invoice')), required);
  expect(await sequenceRowsOf(m.firmaB)).toMatchObject([{ kind: 'invoice', lastNumber: 0, startNumberSetAt: null }]);
  expect(await inCompanyTx(m.userId, m.firmaB, (tx) => invoicingQueries.getSequence(tx, 'sales_report'))).toEqual({ kind: 'sales_report', ...UNSET, version: 1 });
});

test('К8: two transactions that take a number at once get 150 and 151; the number of a transaction that is rolled back is given again', async ({ kantora }) => {
  const m = await maria(kantora);
  await setStartNumber(m.token, m.companyId, 'invoice', '150');
  const invoicing = invoicingService();

  // The first transaction takes its number and stays open; the second one, on another connection, asks meanwhile.
  const firstTook = gate<{ number: string; pid: number }>();
  const letFirstEnd = gate();
  const first = inCompanyTx(m.userId, m.companyId, async (tx) => {
    const number = await invoicing.takeNumber(tx, 'invoice');
    const pid = (await tx.query<{ pid: number }>('select pg_backend_pid() as pid'))[0]?.pid ?? 0;
    firstTook.open({ number, pid });
    await letFirstEnd.promise;
    return number;
  });
  const { number: firstNumber, pid } = await firstTook.promise;
  const second = inCompanyTx(m.userId, m.companyId, (tx) => invoicing.takeNumber(tx, 'invoice'));
  // The second one waits for the row of the sequence the first one holds (ADR-009 §2: "UPDATE заключва реда").
  await expect
    .poll(async () => (await query<{ n: number }>('select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [pid]))[0]?.n)
    .toBe(1);
  letFirstEnd.open();
  expect([firstNumber, await first, await second]).toEqual(['0000000150', '0000000150', '0000000151']); // К8: "различни номера, 150 и 151"

  // К8: "Когато транзакцията, взела 152, се върне, тогава следващото извикване пак връща 152: дупка не остава."
  const failure = new Error('the issuing failed after it took the number');
  let lost = '';
  await expect(
    inCompanyTx(m.userId, m.companyId, async (tx) => {
      lost = await invoicing.takeNumber(tx, 'invoice');
      throw failure;
    }),
  ).rejects.toBe(failure);
  expect(lost).toBe('0000000152');
  expect(await inCompanyTx(m.userId, m.companyId, (tx) => invoicing.takeNumber(tx, 'invoice'))).toBe('0000000152');
  expect((await sequenceRowsOf(m.companyId))[0]?.lastNumber).toBe(152);
});

test('К9: a DELETE of a row of issued_numbers is refused for app_api and for the owner of the migrations; a second row with the number of the sequence is refused by the unique key', async ({ kantora }) => {
  const m = await maria(kantora);
  const { sequenceId, issuedId } = await seedExternalNumber(m.companyId, m.userId, 'invoice', 151);

  await expect(inCompanyTx(m.userId, m.companyId, (tx) => tx.query('delete from app.issued_numbers where id = $1', [issuedId]))).rejects.toThrow(/permission denied/); // К9: app_api
  // К9: "със собственика на миграциите": app_owner, and the superuser of the stack, with and without a condition.
  for (const role of ['app_owner', null]) {
    for (const sql of ['delete from app.issued_numbers where id = $1', 'delete from app.issued_numbers where $1::uuid is not null']) {
      const attempt = inTx(async (c) => {
        if (role !== null) await c.query(`set local role ${role}`);
        await c.query(sql, [issuedId]);
      });
      await expect(attempt, `${role ?? 'superuser'}: ${sql}`).rejects.toThrow(/issued_numbers/);
    }
  }
  expect(await issuedNumbersOf(m.companyId)).toEqual([151]); // the number is still there

  const twice = query(
    `insert into app.issued_numbers (id, created_by, company_id, sequence_id, number, origin, status)
     values (app.uuid_v7(), $1, $2, $3, 151, 'platform', 'issued')`,
    [m.userId, m.companyId, sequenceId],
  );
  await expect(twice).rejects.toThrow(/issued_numbers_company_id_sequence_id_number_key/); // К9: "отказва от уникалния ключ"
  // The same number in the other sequence of the company is another number (ADR-009 §1).
  const protocol = await seedExternalNumber(m.companyId, m.userId, 'protocol_117', 151);
  expect(protocol.sequenceId).not.toBe(sequenceId);
  expect(await issuedNumbersOf(m.companyId)).toEqual([151, 151]);
});

test('К10: a user of another workspace gets 403 on the two routes for Фирма А; the owner of the company reads, and PATCH gives him 403', async ({ kantora }) => {
  const m = await maria(kantora);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);

  const foreign = [
    await getSequences(ivanToken, m.companyId),
    await patchStartNumber(ivanToken, m.companyId, 'invoice', { startNumber: '150', version: 1 }),
  ];
  expect(foreign.map((a) => a.status)).toEqual([403, 403]); // К10
  expectContract('listSequences', foreign[0] ?? { status: 0, body: null });
  expectContract('setSequenceStartNumber', foreign[1] ?? { status: 0, body: null });

  const owner = await loggableCompanyOwner(m, m.companyId, 'Петър Собственик', 'petar');
  const ownerToken = await accessToken(owner.email, owner.password);
  const read = await getSequences(ownerToken, m.companyId);
  expect(read.status).toBe(200); // К10: "Собственик на фирмата чете"
  expectContract('listSequences', read);
  expect(sequencesOf(read).map((s) => s.kind)).toEqual([...KINDS]);
  const write = await patchStartNumber(ownerToken, m.companyId, 'invoice', { startNumber: '150', version: 1 });
  expect(write.status).toBe(403); // К10: "а PATCH му връща 403"
  expectContract('setSequenceStartNumber', write);
  expect(await sequenceRowsOf(m.companyId)).toEqual([]);
});

test('К11: the setting of the start number is in the audit: who, when, which sequence and which number; the two tables have RLS with FORCE, the audit trigger and invoicing as owner', async ({ kantora, audit }) => {
  const m = await maria(kantora);
  const set = await setStartNumber(m.token, m.companyId, 'invoice', '150');
  const rows = (await audit.rows(m.workspaceId)).filter((r) => r.companyId === m.companyId);
  const sequenceId = (await sequenceRowsOf(m.companyId))[0]?.id;
  const row = rows.filter((r) => r.tableName === 'number_sequences');
  expect(row.map((r) => [r.action, r.rowId])).toEqual([['insert', sequenceId]]);
  expect(row[0]?.changes).toMatchObject({ kind: 'invoice', last_number: 149 }); // К11: "коя поредица"
  const event = rows.filter((r) => r.eventKind === 'number_sequence.start_number_set');
  expect(event).toHaveLength(1);
  expect(event[0]?.changes).toMatchObject({ kind: 'invoice', startNumber: '0000000150' }); // К11: "и кой номер"
  for (const r of [...row, ...event]) {
    expect(r.actorUserId).toBe(m.userId); // К11: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // К11: "кога"
    expect(r.workspaceId).toBe(m.workspaceId);
  }
  expect(set.startNumberSetAt).not.toBeNull();

  // A CompanyTx of a company reads only its rows of the two tables, with no condition on the company; none without
  // the setting (ADR-003 §2).
  await seedExternalNumber(m.companyId, m.userId, 'protocol_117', 28);
  await seedExternalNumber(m.firmaB, m.userId, 'invoice', 7);
  type Reader = (sql: string) => Promise<{ id: string }[]>;
  const readAll = async (read: Reader) => {
    const of = async (table: string) => [...new Set((await read(`select company_id::text as id from app.${table}`)).map((r) => r.id))];
    return { sequences: await of('number_sequences'), numbers: await of('issued_numbers') };
  };
  const inCompany = (companyId: string) => inCompanyTx(m.userId, companyId, (tx) => readAll((sql) => tx.query<{ id: string }>(sql)));
  expect(await inCompany(m.companyId)).toEqual({ sequences: [m.companyId], numbers: [m.companyId] });
  expect(await inCompany(m.firmaB)).toEqual({ sequences: [m.firmaB], numbers: [m.firmaB] });
  const unset = await inTx(async (c) => {
    await c.query('set local role app_api');
    return readAll(async (sql) => (await c.query<{ id: string }>(sql)).rows);
  });
  expect(unset).toEqual({ sequences: [], numbers: [] });

  const tables = await query<{ name: string; rls: boolean; force: boolean; audit: boolean }>(
    `select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as force,
            exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                     where t.tgrelid = c.oid and p.proname = 'audit_row' and not t.tgisinternal) as audit
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relname in ('number_sequences', 'issued_numbers') order by c.relname`,
  );
  expect(tables).toEqual([
    { name: 'issued_numbers', rls: true, force: true, audit: true }, // К11
    { name: 'number_sequences', rls: true, force: true, audit: true },
  ]);
  const owners = readFileSync(join(repoRoot(), 'packages/db/owners.ts'), 'utf8');
  expect(owners).toContain("invoicing: ['number_sequences', 'issued_numbers']"); // К11: "в owners.ts при invoicing"
});
