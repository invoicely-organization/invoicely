// INV-125 "API: файловете в Storage (модул files)": the criteria a test can show without a database: the settings (К7,
// К9), the bucket at start with the client of Storage replaced (К8), the 5 minutes of a signed address of the local
// driver (К5) and what reaches the log (К10). The criteria on the table and the route are in
// e2e/scenarios/inv125-faylove-api.spec.ts, the start of the api without the key in e2e/files-start.test.mjs.
//
// Contract assumed (the task names the behaviour; the names are the test author's):
// - readConfig gives `files`: { driver: 'supabase', supabaseUrl, secretKey } (the default) or { driver: 'local',
//   localDir }, from FILES_DRIVER, FILES_LOCAL_DIR, SUPABASE_URL and SUPABASE_SECRET_KEY.
// - fileStorageOf(files, clock, log) gives the storage of the setting; without the key it is one whose every action
//   is 503 STORAGE_NOT_CONFIGURED, and the log gets the line of the task.
// - SupabaseFileStorage(api, log) works through `api`, the part of the client of @supabase/storage-js it uses
//   (listBuckets, createBucket, from(bucket).upload, from(bucket).createSignedUrl); ensureBucket() is its start.
// - LocalFileStorage(dir, clock): put, signedUrl and read(path, expires, signature), which gives the file only for an
//   address it signed and only before `expires`.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { STORAGE_NOT_CONFIGURED_MESSAGE } from '@invoicely/shared';
import { Clock } from '../../common/clock/index.js';
import { ConfigError, readConfig } from '../../common/config/index.js';
import { CompanyTx } from '../../common/db/company-tx.js';
import { Database } from '../../common/db/index.js';
import { FilesService } from './files.service.js';
import { FILES_BUCKET, type FileStorage } from './files.storage.js';
import { LocalFileStorage } from './local.storage.js';
import { fileStorageOf } from './storage-of.js';
import { type StorageApi, SupabaseFileStorage } from './supabase.storage.js';

const BASE = {
  MIGRATIONS_DATABASE_URL: 'postgresql://app_owner@127.0.0.1:5432/postgres',
  DATABASE_URL: 'postgresql://app_api@127.0.0.1:5432/postgres',
};
const SUPABASE_URL = 'https://staging-project.supabase.test';
const MADE_UP_ACCESS = 'made-up-access-of-the-test'; // stands for SUPABASE_SECRET_KEY
const COMPANY = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4a01';
const USER = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4a02';
const SHA = 'a'.repeat(64);
const PATH = `${COMPANY}/${SHA}`;
const NAME = 'Фактура 0000000150.pdf';
const CONTENT = 'съдържанието на файла';
const NOT_CONFIGURED = { code: 'STORAGE_NOT_CONFIGURED', status: 503, message: 'Файловете не са настроени. Опитай по-късно.' };
const NO_KEY_LINE = 'Storage не е настроен: липсва SUPABASE_SECRET_KEY';

function logOf() {
  const lines: string[] = [];
  const add = (message: unknown): void => {
    lines.push(String(message));
  };
  return { lines, log: { log: add, warn: add, error: add } };
}

// A CompanyTx that finds no row: enough for a `store` that must stop at the storage.
function emptyTx(): CompanyTx {
  const client = { query: () => Promise.resolve({ rows: [] }) };
  return new CompanyTx(client as unknown as PoolClient, USER, COMPANY);
}

interface FakeStorage {
  api: StorageApi;
  calls: string[];
  created: { id: string; options: { public: boolean } }[];
}

// The client of Storage, replaced (К8): it remembers what was asked of it.
function fakeStorage(buckets: string[], failing: 'nothing' | 'everything' = 'nothing'): FakeStorage {
  const calls: string[] = [];
  const created: FakeStorage['created'] = [];
  const error = failing === 'everything' ? { message: 'Storage answers 500' } : null;
  const api: StorageApi = {
    listBuckets: () => {
      calls.push('listBuckets');
      return Promise.resolve(error === null ? { data: buckets.map((name) => ({ id: name, name })), error: null } : { data: null, error });
    },
    createBucket: (id, options) => {
      calls.push('createBucket');
      created.push({ id, options });
      return Promise.resolve({ data: error === null ? { name: id } : null, error });
    },
    from: (bucket) => ({
      upload: (path) => {
        calls.push(`upload ${bucket} ${path}`);
        return Promise.resolve({ data: error === null ? { path } : null, error });
      },
      createSignedUrl: (path, expiresIn) => {
        calls.push(`createSignedUrl ${bucket} ${path} ${expiresIn}`);
        const signedUrl = `${SUPABASE_URL}/storage/v1/object/sign/${bucket}/${path}?token=signed-by-the-fake`;
        return Promise.resolve(error === null ? { data: { signedUrl }, error: null } : { data: null, error });
      },
    }),
  };
  return { api, calls, created };
}

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'invoicely-inv125-'));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('INV-125: the settings of the files', () => {
  test('К7: without FILES_DRIVER the driver is supabase, and without SUPABASE_SECRET_KEY the configuration is still valid', () => {
    expect(readConfig({ ...BASE, SUPABASE_URL }).files).toEqual({ driver: 'supabase', supabaseUrl: SUPABASE_URL, secretKey: null });
    expect(readConfig({ ...BASE, SUPABASE_URL, SUPABASE_SECRET_KEY: '' }).files).toMatchObject({ secretKey: null });
    expect(readConfig({ ...BASE, SUPABASE_URL, FILES_DRIVER: 'supabase', SUPABASE_SECRET_KEY: MADE_UP_ACCESS }).files).toEqual({
      driver: 'supabase',
      supabaseUrl: SUPABASE_URL,
      secretKey: MADE_UP_ACCESS,
    });
  });

  test('К9: FILES_DRIVER=local keeps the files in FILES_LOCAL_DIR; without the folder, or with another driver, the start stops and names the variable', () => {
    expect(readConfig({ ...BASE, FILES_DRIVER: 'local', FILES_LOCAL_DIR: '/tmp/invoicely-files' }).files).toEqual({
      driver: 'local',
      localDir: '/tmp/invoicely-files',
    });
    expect(() => readConfig({ ...BASE, FILES_DRIVER: 'local' })).toThrow(ConfigError);
    expect(() => readConfig({ ...BASE, FILES_DRIVER: 'local' })).toThrow(/FILES_LOCAL_DIR/);
    expect(() => readConfig({ ...BASE, FILES_DRIVER: 'disk' })).toThrow(/FILES_DRIVER/);
  });
});

describe('INV-125: the storage without the key', () => {
  test('К7: with the driver supabase and no SUPABASE_SECRET_KEY the log says so, and store and the signed address are 503 STORAGE_NOT_CONFIGURED', async () => {
    const { lines, log } = logOf();
    const storage = fileStorageOf({ driver: 'supabase', supabaseUrl: SUPABASE_URL, secretKey: null }, new Clock(false), log);
    expect(lines).toEqual([NO_KEY_LINE]); // К7: "логът има реда"
    expect(STORAGE_NOT_CONFIGURED_MESSAGE).toBe(NOT_CONFIGURED.message); // the text of the task is the one of the contract

    const service = new FilesService(new Database(BASE.DATABASE_URL, 0), new Clock(false), storage);
    const stored = service.store(emptyTx(), { bytes: Buffer.from(CONTENT), mime: 'application/pdf', originalName: NAME });
    await expect(stored).rejects.toMatchObject(NOT_CONFIGURED); // К7: "store ... 503"
    const expiresAt = new Date(Date.now() + 300_000);
    await expect(storage.signedUrl(PATH, { expiresAt, apiOrigin: 'http://127.0.0.1:3000' })).rejects.toMatchObject(NOT_CONFIGURED);
  });
});

describe('INV-125: the bucket at the start of the api', () => {
  test('К8: when the bucket company-files is missing, the start creates it as private', async () => {
    const fake = fakeStorage(['another-bucket']);
    await new SupabaseFileStorage(fake.api, logOf().log).ensureBucket();
    expect(FILES_BUCKET).toBe('company-files');
    expect(fake.created).toEqual([{ id: 'company-files', options: { public: false } }]); // К8: "я създава като частна"
  });

  test('К8: when the bucket company-files is there, the start does not touch it', async () => {
    const fake = fakeStorage(['company-files']);
    await new SupabaseFileStorage(fake.api, logOf().log).ensureBucket();
    expect(fake.calls).toEqual(['listBuckets']); // К8: "когато я има, не я пипа"
  });

  test('К8: with the key the storage of the setting is the one of Supabase: a file goes to company-files under its path, the address is for 5 minutes', async () => {
    const fake = fakeStorage(['company-files']);
    const storage: FileStorage = new SupabaseFileStorage(fake.api, logOf().log);
    await storage.put(PATH, Buffer.from(CONTENT), 'application/pdf');
    const url = await storage.signedUrl(PATH, { expiresAt: new Date(Date.now() + 300_000), apiOrigin: 'http://127.0.0.1:3000' });
    expect(fake.calls).toEqual([`upload company-files ${PATH}`, `createSignedUrl company-files ${PATH} 300`]);
    expect(url).toContain(`/object/sign/company-files/${PATH}`);
  });
});

describe('INV-125: the local driver', () => {
  test('К9: the file is in the folder under {companyId}/{sha256}, and its signed address gives the same bytes', async () => {
    const dir = tempDir();
    const clock = new Clock(true);
    const storage = new LocalFileStorage(dir, clock);
    await storage.put(PATH, Buffer.from(CONTENT), 'application/pdf');
    expect(readFileSync(join(dir, COMPANY, SHA)).toString()).toBe(CONTENT); // К9: "файловете са във FILES_LOCAL_DIR"

    const expiresAt = new Date(clock.now().getTime() + 300_000);
    const url = new URL(await storage.signedUrl(PATH, { expiresAt, apiOrigin: 'http://127.0.0.1:3000' }));
    expect(url.origin).toBe('http://127.0.0.1:3000'); // "подписаният адрес е маршрут на api"
    const expires = url.searchParams.get('expires') ?? '';
    const signature = url.searchParams.get('signature') ?? '';
    const file = await storage.read(PATH, expires, signature);
    expect(file?.mime).toBe('application/pdf');
    expect(Buffer.from(file?.bytes ?? []).toString()).toBe(CONTENT);

    // An address nobody signed gives nothing: another file, a later end, a changed signature.
    expect(await storage.read(`${COMPANY}/${'b'.repeat(64)}`, expires, signature)).toBeNull();
    expect(await storage.read(PATH, String(Number(expires) + 60_000), signature)).toBeNull();
    expect(await storage.read(PATH, expires, signature.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).toBeNull();
    expect(await storage.read(`../${SHA}`, expires, signature)).toBeNull();
  });

  test('К5: the signed address gives the file until 5 minutes pass, and not after', async () => {
    const clock = new Clock(true);
    const storage = new LocalFileStorage(tempDir(), clock);
    await storage.put(PATH, Buffer.from(CONTENT), 'application/pdf');
    const expiresAt = new Date(clock.now().getTime() + 300_000);
    const url = new URL(await storage.signedUrl(PATH, { expiresAt, apiOrigin: 'http://127.0.0.1:3000' }));
    const expires = url.searchParams.get('expires') ?? '';
    const signature = url.searchParams.get('signature') ?? '';

    clock.advance(290_000);
    expect(await storage.read(PATH, expires, signature)).not.toBeNull(); // 4 min 50 s: still valid
    clock.advance(11_000);
    expect(await storage.read(PATH, expires, signature)).toBeNull(); // К5: "когато минат 5 минути"
  });
});

describe('INV-125: what reaches the log', () => {
  test('К10: a stored file and a signed address leave no name, content or address in the log; a failing Storage is logged without them and without the key', async () => {
    const { lines, log } = logOf();
    const working = fileStorageOf({ driver: 'supabase', supabaseUrl: SUPABASE_URL, secretKey: MADE_UP_ACCESS }, new Clock(false), log);
    expect(working).toBeInstanceOf(SupabaseFileStorage);

    const fake = fakeStorage(['company-files']);
    const started = new SupabaseFileStorage(fake.api, log);
    await started.ensureBucket();
    const storage: FileStorage = started;
    await storage.put(PATH, Buffer.from(CONTENT), 'application/pdf');
    const url = await storage.signedUrl(PATH, { expiresAt: new Date(Date.now() + 300_000), apiOrigin: 'http://127.0.0.1:3000' });
    expect(lines).toEqual([]); // К10: nothing is logged for a file that is stored or signed

    const refused = new SupabaseFileStorage(fakeStorage([], 'everything').api, log);
    await refused.onModuleInit(); // the start goes on when Storage does not answer
    const broken: FileStorage = refused;
    const failures: string[] = [];
    await broken.put(PATH, Buffer.from(CONTENT), 'application/pdf').catch((error: unknown) => failures.push(String(error)));
    await broken
      .signedUrl(PATH, { expiresAt: new Date(Date.now() + 300_000), apiOrigin: 'http://127.0.0.1:3000' })
      .catch((error: unknown) => failures.push(String(error)));
    expect(failures).toHaveLength(2);
    expect(lines.length).toBeGreaterThan(0);
    for (const text of [...lines, ...failures]) {
      expect(text).not.toContain(MADE_UP_ACCESS); // К10: "ключът не се появява никъде"
      expect(text).not.toContain(NAME);
      expect(text).not.toContain(CONTENT);
      expect(text).not.toContain(url);
      expect(text).not.toContain(SHA); // the path of a file is not logged either
    }
  });
});
