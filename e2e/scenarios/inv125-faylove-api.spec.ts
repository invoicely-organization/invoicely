// INV-125 "API: файловете в Storage (модул files)": the criteria on the table `files` and the route of the signed
// address, against the local stack (the api of the PR with FILES_DRIVER=local, Supabase Auth, the database). No
// browser. The settings, the bucket at start and the log are in apps/api/src/modules/files/files.test.ts (К7–К10), the
// start of the api without the key in e2e/files-start.test.mjs (К7, К9, К10). The contract these tests assume is at
// the top of e2e/support/files.ts.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../support/test';
import { apiNow } from '../support/clock';
import { isLocal, repoRoot } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import { createCompany, FIRMA_A, FIRMA_B } from '../support/companies';
import { errorOf, expectContract, inCompanyTx } from '../support/counterparties';
import { fileRowsOf, filesDir, filesService, getDownloadUrl } from '../support/files';
import * as filesQueries from '../../apps/api/src/modules/files/files.queries.ts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };
const PDF = 'application/pdf';
const NAME = 'Фактура 0000000150.pdf';
const FIVE_MINUTES_MS = 300_000;

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string }>;

// Мария with Фирма А ЕООД and Фирма Б ООД, new: no file yet.
async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  const firmaB = await createCompany(token, k.workspaceId, FIRMA_B);
  return { ...k, token, companyId, firmaB };
}

// A PDF of 12 KB (К1) no other test has: the bytes after the header are random.
function pdf12kb(): Buffer {
  return Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(12 * 1024 - 9)]);
}

const sha256Of = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

function store(userId: string, companyId: string, bytes: Buffer, originalName = NAME) {
  return inCompanyTx(userId, companyId, (tx) => filesService().store(tx, { bytes, mime: PDF, originalName }));
}

test('К1: store of a PDF of 12 KB for Фирма А leaves a row in files with sha256, mime, size and name, and the file in the storage under {companyId}/{sha256}', async ({ kantora }) => {
  const m = await maria(kantora);
  const bytes = pdf12kb();
  const sha256 = sha256Of(bytes);
  const stored = await store(m.userId, m.companyId, bytes);
  const expected = { storagePath: `${m.companyId}/${sha256}`, sha256, mime: PDF, size: 12 * 1024, originalName: NAME };
  expect(stored).toMatchObject(expected);
  expect(await fileRowsOf(m.companyId)).toEqual([{ id: stored.id, companyId: m.companyId, createdBy: m.userId, ...expected }]); // К1
  expect(readFileSync(join(filesDir(), m.companyId, sha256)).equals(bytes)).toBe(true); // К1: "файлът е в хранилището"
  // The other modules read the record through filesQueries.get; a file of another company is not there.
  expect(await inCompanyTx(m.userId, m.companyId, (tx) => filesQueries.get(tx, stored.id))).toEqual(stored);
  expect(await inCompanyTx(m.userId, m.firmaB, (tx) => filesQueries.get(tx, stored.id))).toBeNull();
});

test('К2: the same bytes a second time for the same company give the first record and no second row; for Фирма Б they make its own row', async ({ kantora }) => {
  const m = await maria(kantora);
  const bytes = pdf12kb();
  const first = await store(m.userId, m.companyId, bytes);
  const second = await store(m.userId, m.companyId, bytes, 'същият файл с друго име.pdf');
  expect(second).toEqual(first); // К2: "се връща първият запис"
  expect(await fileRowsOf(m.companyId)).toHaveLength(1); // К2: "втори ред няма"

  // Two at the same time: one row, the same record for both.
  const other = pdf12kb();
  const [a, b] = await Promise.all([store(m.userId, m.companyId, other), store(m.userId, m.companyId, other)]);
  expect(a.id).toBe(b.id);
  expect(await fileRowsOf(m.companyId)).toHaveLength(2);

  const ofB = await store(m.userId, m.firmaB, bytes);
  expect(ofB.id).not.toBe(first.id); // К2: "Същите байтове за Фирма Б правят неин отделен ред"
  expect(ofB.storagePath).toBe(`${m.firmaB}/${first.sha256}`);
  expect((await fileRowsOf(m.firmaB)).map((r) => r.id)).toEqual([ofB.id]);
});

test('К3: when the write into the storage fails, no row stays in files', async ({ kantora }) => {
  const m = await maria(kantora);
  const down = {
    put: () => Promise.reject(new Error('the storage is down')),
    signedUrl: () => Promise.reject(new Error('the storage is down')),
  };
  const bytes = pdf12kb();
  const failed = inCompanyTx(m.userId, m.companyId, (tx) => filesService(down).store(tx, { bytes, mime: PDF, originalName: NAME }));
  await expect(failed).rejects.toThrow('the storage is down');
  expect(await fileRowsOf(m.companyId)).toEqual([]); // К3
  expect(existsSync(join(filesDir(), m.companyId, sha256Of(bytes)))).toBe(false);
});

test('К4, К9: GET /files/{fileId}/download-url of a file of my company gives url and expiresAt 5 minutes ahead by the schema of the contract, and the address gives the same bytes', async ({ kantora }) => {
  const m = await maria(kantora);
  const bytes = pdf12kb();
  const stored = await store(m.userId, m.companyId, bytes);
  const now = await apiNow();
  const r = await getDownloadUrl(m.token, m.companyId, stored.id);
  expect(r.status).toBe(200);
  expectContract('getFileDownloadUrl', r); // К4: "отговорът минава през схемата от packages/shared"
  const { url, expiresAt } = r.body as { url: string; expiresAt: string };
  expect(Math.abs(Date.parse(expiresAt) - (now.getTime() + FIVE_MINUTES_MS))).toBeLessThan(30_000); // К4: "5 минути напред"

  const file = await fetch(url); // no login: the address itself is the access (К9: "подписаният адрес работи")
  expect(file.status).toBe(200);
  expect(file.headers.get('content-type')).toBe(PDF);
  expect(Buffer.from(await file.arrayBuffer()).equals(bytes)).toBe(true); // К4: "адресът връща същите байтове"

  // An address the api did not sign gives nothing.
  const forged = new URL(url);
  forged.searchParams.set('expires', String(Date.parse(expiresAt) + 3_600_000));
  expect((await fetch(forged)).status).toBe(404);
});

test('К5: when 5 minutes pass, the address no longer gives the file', { tag: '@clock' }, async ({ kantora, clock }) => {
  const m = await maria(kantora);
  const stored = await store(m.userId, m.companyId, pdf12kb());
  const r = await getDownloadUrl(m.token, m.companyId, stored.id);
  expect(r.status).toBe(200);
  const { url } = r.body as { url: string };
  await clock.advance(FIVE_MINUTES_MS - 30_000);
  expect((await fetch(url)).status).toBe(200); // 4 min 30 s: still valid
  await clock.advance(31_000);
  const late = await fetch(url);
  expect(late.status).toBe(404); // К5
  expect(((await late.json()) as { error?: { code?: string } }).error?.code).toBe('NOT_FOUND');
});

test('К6: a user of another workspace gets 403 for a file of Фирма А; a file of another company asked through my company is 404', async ({ kantora }) => {
  const m = await maria(kantora);
  const stored = await store(m.userId, m.companyId, pdf12kb());
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);

  const foreign = await getDownloadUrl(ivanToken, m.companyId, stored.id);
  expect(foreign.status).toBe(403); // К6: "потребител от друга кантора"
  expectContract('getFileDownloadUrl', foreign);
  expect(errorOf(foreign).code).toBe('FORBIDDEN');

  const throughB = await getDownloadUrl(m.token, m.firmaB, stored.id);
  expect(throughB.status).toBe(404); // К6: "през моя фирма файл на друга фирма"
  expectContract('getFileDownloadUrl', throughB);
  expect(errorOf(throughB).code).toBe('NOT_FOUND');

  const missing = await getDownloadUrl(m.token, m.companyId, '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d');
  expect(missing.status).toBe(404);
  const notAnId = await getDownloadUrl(m.token, m.companyId, 'file-1');
  expect(notAnId.status).toBe(400);
  expectContract('getFileDownloadUrl', notAnId);
});

test('К11: the store of a file is in the audit with who, when and for which company; files is under RLS with FORCE and is of module files in owners.ts', async ({ kantora, audit }) => {
  const m = await maria(kantora);
  const stored = await store(m.userId, m.companyId, pdf12kb());

  const rows = (await audit.rows(m.workspaceId)).filter((r) => r.tableName === 'files');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ action: 'insert', rowId: stored.id, actorKind: 'user', actorUserId: m.userId, companyId: m.companyId }); // К11: "кой ... за коя фирма"
  expect(Math.abs(Date.parse(rows[0]?.at ?? '') - Date.now())).toBeLessThan(120_000); // К11: "кога" (the clock of the database)

  // Under RLS: app_api sees the files of the company of the transaction only, and nothing without the settings.
  const idsIn = (companyId: string) => inCompanyTx(m.userId, companyId, (tx) => tx.query<{ id: string }>('select id::text as id from app.files'));
  expect(await idsIn(m.companyId)).toEqual([{ id: stored.id }]);
  expect(await idsIn(m.firmaB)).toEqual([]);
  const unset = await inTx(async (c) => {
    await c.query('set local role app_api');
    return (await c.query<{ id: string }>('select id::text as id from app.files')).rows;
  });
  expect(unset).toEqual([]);

  const tables = await query<{ name: string; rls: boolean; force: boolean; audit: boolean }>(
    `select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as force,
            exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                     where t.tgrelid = c.oid and p.proname = 'audit_row' and not t.tgisinternal) as audit
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app' and c.relname = 'files'`,
  );
  expect(tables).toEqual([{ name: 'files', rls: true, force: true, audit: true }]); // К11: "под RLS с FORCE"
  // A file is not deleted and not changed: the role of the api may only read and add.
  const rights = await query<{ privilege: string }>(
    `select privilege_type as privilege from information_schema.role_table_grants
      where table_schema = 'app' and table_name = 'files' and grantee = 'app_api' order by 1`,
  );
  expect(rights.map((r) => r.privilege)).toEqual(['INSERT', 'SELECT']);
  const owners = readFileSync(join(repoRoot(), 'packages/db/owners.ts'), 'utf8');
  expect(owners).toContain("files: ['files']"); // К11: "в owners.ts при files"
});
