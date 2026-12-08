// INV-125 К7, К9 and К10: the start of the api with and without the settings of the files, against a real Postgres and
// the built api this test starts itself (e2e/support/own-api.mjs): the local stack of `pnpm e2e` runs one api with
// FILES_DRIVER=local, where an api without SUPABASE_SECRET_KEY and the log of a start cannot be shown. The other
// criteria are in e2e/scenarios/inv125-faylove-api.spec.ts and apps/api/src/modules/files/files.test.ts.
// Runs where Docker is (CI); in a session without Docker it is skipped with a message.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { hasDocker, ownStack, psqlOk, stopApi } from './support/own-api.mjs';

const { fetch } = globalThis;
const skip = !hasDocker && !process.env.CI ? 'INV-125 К7, К9, К10: няма Docker; тестът върви в CI.' : false;

// Made-up people and firms (ЕИК with a valid check digit, e2e/support/companies.ts).
const MARIA = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4125';
const NO_KEY_LINE = 'Storage не е настроен: липсва SUPABASE_SECRET_KEY';
const NOT_CONFIGURED = { code: 'STORAGE_NOT_CONFIGURED', message: 'Файловете не са настроени. Опитай по-късно.' };
const MADE_UP_ACCESS = 'made-up-access-of-the-test'; // stands for SUPABASE_SECRET_KEY
const NAME = 'Фактура 0000000150.pdf';
const firma = (eik, name) => ({
  eik, name, street: 'бул. „Примерен“', streetNo: '25', city: 'Пловдив', postalCode: '4000', region: 'Пловдив', country: 'BG',
  phone: '+359 32 000 000', email: 'office@firma-a.test', startDate: '2026-11-01',
});

describe('INV-125: the api with and without the settings of the files', { skip, concurrency: true }, () => {
  let stack;
  let maria;
  const dirs = [];

  before(async () => {
    stack = await ownStack('inv125');
    maria = stack.tokenOf(MARIA, 'maria.inv125@kantora-a.test', 'Мария Тестова');
  }, { timeout: 900_000 });

  after(async () => {
    await stack?.stop();
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });

  // Фирма А ЕООД of Мария in the database of `api`.
  async function firmaA(api) {
    const me = await stack.call(api, maria, 'GET', '/me');
    assert.equal(me.status, 200, JSON.stringify(me.body));
    const company = await stack.call(api, maria, 'POST', `/workspaces/${me.body.workspaces[0].id}/companies`, firma('204561239', 'Фирма А ЕООД'));
    assert.equal(company.status, 201, JSON.stringify(company.body));
    return company.body.id;
  }

  test('К7, К9: with the driver supabase and no SUPABASE_SECRET_KEY the api starts, /health/ready is 200, the log has the line, download-url is 503 STORAGE_NOT_CONFIGURED and the route of the local files is 404', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    const api = await stack.startOn(db, { JOBS_ENABLED: 'false' }); // no FILES_DRIVER: supabase; no key
    assert.equal((await fetch(`${api.url}/health/ready`)).status, 200); // К7
    assert.ok(api.out.includes(NO_KEY_LINE), `the log has no line "${NO_KEY_LINE}":\n${api.out.slice(-2000)}`); // К7

    const companyId = await firmaA(api);
    // A record of a file, as one stored before the key was taken away: the api cannot store one without the key.
    const fileId = randomUUID();
    const sha256 = createHash('sha256').update(fileId).digest('hex');
    psqlOk(stack.pg.name, `insert into app.files (id, created_by, company_id, storage_path, sha256, mime, size, original_name)
      values ('${fileId}', '${MARIA}', '${companyId}', '${companyId}/${sha256}', '${sha256}', 'application/pdf', 12288, 'faktura.pdf');`, db);
    const r = await stack.call(api, maria, 'GET', `/companies/${companyId}/files/${fileId}/download-url`);
    assert.equal(r.status, 503, JSON.stringify(r.body)); // К7
    assert.equal(r.body.error.code, NOT_CONFIGURED.code);
    assert.equal(r.body.error.message, NOT_CONFIGURED.message);
    assert.equal((await fetch(`${api.url}/health/ready`)).status, 200); // the rest of the api works as before

    // К9: "в режим supabase маршрутът за локалните файлове връща 404"
    const local = await fetch(`${api.url}/api/v1/local-files/${companyId}/${sha256}?expires=${Date.now() + 300_000}&signature=${'0'.repeat(64)}`);
    assert.equal(local.status, 404);
    await stopApi(api);
  });

  test('К7, К10: with a key Storage does not take, the api still starts and the key is nowhere in the log', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    // SUPABASE_URL of this stack is the made-up issuer of logins: it has no Storage, so the check of the bucket fails.
    const api = await stack.startOn(db, { JOBS_ENABLED: 'false', FILES_DRIVER: 'supabase', SUPABASE_SECRET_KEY: MADE_UP_ACCESS });
    assert.equal((await fetch(`${api.url}/health/ready`)).status, 200);
    assert.ok(!api.out.includes(NO_KEY_LINE), 'the key is set, yet the log says it is missing');
    assert.ok(/company-files/.test(api.out), `the log does not say the bucket was not checked:\n${api.out.slice(-2000)}`);
    assert.ok(!api.out.includes(MADE_UP_ACCESS), 'the key is in the log'); // К10: "ключът не се появява никъде"
    await stopApi(api);
  });

  test('К9, К10: with the driver local a stored file is in FILES_LOCAL_DIR, its signed address gives the same bytes, and the log has no name, content or address', { timeout: 300_000 }, async () => {
    const db = stack.newDatabase();
    const dir = mkdtempSync(join(tmpdir(), 'invoicely-inv125-files-'));
    dirs.push(dir);
    const api = await stack.startOn(db, { JOBS_ENABLED: 'false', FILES_DRIVER: 'local', FILES_LOCAL_DIR: dir, SUPABASE_SECRET_KEY: MADE_UP_ACCESS });
    assert.ok(!api.out.includes(NO_KEY_LINE)); // the local driver needs no key
    const companyId = await firmaA(api);

    // The service of the build, as another module holds it (the task gives no route that stores a file).
    const load = createRequire(join(stack.buildDir, 'main.js'));
    const { FilesService } = load('./modules/files/files.service.js');
    const { LocalFileStorage } = load('./modules/files/local.storage.js');
    const { Database } = load('./common/db/database.js');
    const { Clock } = load('./common/clock/clock.js');
    const clock = new Clock(false);
    const database = new Database(stack.apiDatabaseUrl(db), 0);
    const service = new FilesService(database, clock, new LocalFileStorage(dir, clock));
    const content = `%PDF-1.7 ${randomBytes(24).toString('hex')}`;
    const bytes = Buffer.from(content);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    let stored;
    try {
      stored = await database.withCompanyTx({ userId: MARIA, companyId }, (tx) => service.store(tx, { bytes, mime: 'application/pdf', originalName: NAME }));
    } finally {
      await database.onModuleDestroy();
    }
    assert.ok(readFileSync(join(dir, companyId, sha256)).equals(bytes)); // К9: "файловете са във FILES_LOCAL_DIR"

    const r = await stack.call(api, maria, 'GET', `/companies/${companyId}/files/${stored.id}/download-url`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.url.startsWith(`${api.url}/api/v1/local-files/`), r.body.url); // "подписаният адрес е маршрут на api"
    const file = await fetch(r.body.url);
    assert.equal(file.status, 200);
    assert.ok(Buffer.from(await file.arrayBuffer()).equals(bytes)); // К9: "подписаният адрес работи"

    // К10
    const signature = new URL(r.body.url).searchParams.get('signature');
    for (const [what, text] of [['the name of the file', NAME], ['the content', content], ['the signed address', r.body.url], ['the signature', signature], ['the key', MADE_UP_ACCESS]]) {
      assert.ok(!api.out.includes(text), `${what} is in the log of the api`);
    }
    await stopApi(api);
  });
});
