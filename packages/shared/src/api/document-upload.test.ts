// INV-133 "Качване: договор": the registry, the request schemas, the enums and the error codes of packages/shared.
// К1 (registry, PAYMENT_METHODS, ERROR_CODES, the limits), К2 (the schema of POST /files/upload-url), К3 (the schema of
// POST /documents/manual), К4 (openapi.json, the generated client, a second build changes nothing), К5 (GET /jobs/{jobId}
// in the registry), К12 (the paths the branch changes). The mocks (К5 result, К6–К11) are tested in
// apps/web/src/shared/api/mocks/document-upload.test.ts and document-manual.test.ts.
//
// Contract this test assumes (the task names the routes, the fields, the codes and the texts, not every shape; say so
// in the PR if it differs, and the test author decides):
// - The four routes are records of `routes` (INV-106 registry), found by method and path without /api/v1:
//     POST /companies/{companyId}/files/upload-url     200, Idempotency-Key
//     POST /companies/{companyId}/documents            202, Idempotency-Key
//     POST /companies/{companyId}/documents/manual     201, Idempotency-Key
//     GET  /companies/{companyId}/jobs/{jobId}         200 (M1 had it neither in the registry nor in M1_ROUTES, so this
//                                                          task adds it, К5)
//   The request schema of a POST is `route.body`.
// - A field error of a request schema carries its code (UNSUPPORTED_FILE_TYPE, ...) as the zod issue's `params.code`
//   (zod has no free issue codes), or as the issue `code` itself; its `message` is the text of the task's table.
// - "днес" of `issueDate` is the date in Sofia (ADR-001 §6 `todaySofia`; CLAUDE.md `common/clock`) read from the system
//   clock when the schema parses, so the test sets the clock with vi.setSystemTime.
// - The limits (20 MB, the three file types, 50 files) are exported from @invoicely/shared under names the implementer
//   picks; the test finds them by value.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { z } from 'zod';
import * as shared from '../index.ts';
import { DOCUMENT_DIRECTIONS } from '../enums.ts';
import { ERROR_CODES, ERROR_STATUS } from './errors.ts';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const UPLOAD_URL_PATH = '/companies/{companyId}/files/upload-url'; // "Какво правим": POST /files/upload-url
const DOCUMENTS_PATH = '/companies/{companyId}/documents'; // "Какво правим": POST /documents
const MANUAL_PATH = '/companies/{companyId}/documents/manual'; // "Какво правим": POST /documents/manual
const JOB_PATH = '/companies/{companyId}/jobs/{jobId}'; // "Какво правим": GET /jobs/{jobId} (от M1); ADR-002 §8

// The texts of the task's table of codes.
const MSG_UNSUPPORTED = 'Форматът не се поддържа. Качи PDF, JPG или PNG.'; // UNSUPPORTED_FILE_TYPE
const MSG_TOO_LARGE = 'Файлът е над 20 MB.'; // FILE_TOO_LARGE
const MSG_EMPTY = 'Файлът е празен.'; // FILE_EMPTY
const MSG_DATE_IN_FUTURE = 'Датата не може да е в бъдещето'; // DATE_IN_FUTURE
const MSG_DESCRIPTION_SHORT = 'Опиши разхода с поне 10 знака'; // DESCRIPTION_TOO_SHORT
const MSG_REQUIRED = 'Задължително поле'; // "Празно задължително поле дава ... „Задължително поле“"

// Made-up ids (UUID v7, ADR-002 §8).
const COMPANY_ID = '0193e5a1-3c4d-7e5f-8a6b-7c8d9e0f1a21';
const FILE_ID = '0193e5a1-3c4d-7e5f-8a6b-7c8d9e0f1a22';
const JOB_ID = '0193e5a1-3c4d-7e5f-8a6b-7c8d9e0f1a23';

// 64 lowercase hex characters (the table: "64 шестнадесетични знака, малки букви"; example "9f2c…").
const SHA256_FAKTURA = '9f2c4e1a7b3d5f6082a4c6e8b0d2f4a69f2c4e1a7b3d5f6082a4c6e8b0d2f4a6'; // gitleaks:allow (a made-up digest)

// The examples of the task's table of fields.
const UPLOAD_EXAMPLE = {
  originalName: 'faktura-telekom.pdf',
  mime: 'application/pdf',
  sizeBytes: 48211,
  sha256: SHA256_FAKTURA,
};
const MANUAL_EXAMPLE = {
  issueDate: '2026-11-28',
  grossCents: 2793,
  currency: 'EUR',
  description: 'Материали от магазин, платени с картата на фирмата',
  paymentMethod: 'card',
};

// К3: "днес 01.12.2026", 10:00 Sofia time (as the clock of the E2E stack, CLAUDE.md).
const TODAY_SOFIA_MORNING = '2026-12-01T10:00:00+02:00';

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) {
    throw new Error(`no ${method} ${path} in the registry; routes: ${routes.map((r) => `${r.method} ${r.path}`).join(', ')}`);
  }
  return found;
}

function bodyOf(method: ApiRoute['method'], path: string): z.ZodType {
  const body = registryRoute(method, path).body;
  if (body === undefined) throw new Error(`${method} ${path} has no body schema`);
  return body;
}

const uploadUrlSchema = () => bodyOf('POST', UPLOAD_URL_PATH);
const documentsSchema = () => bodyOf('POST', DOCUMENTS_PATH);
const manualSchema = () => bodyOf('POST', MANUAL_PATH);

interface FieldIssue {
  readonly codes: readonly string[];
  readonly message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// The issues of `field`: each with its codes (the zod `code` and `params.code`) and message.
function fieldIssues(schema: z.ZodType, value: unknown, field: string): FieldIssue[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues
    .filter((i) => i.path[0] === field)
    .map((i) => {
      const params: unknown = 'params' in i ? i.params : undefined;
      const paramCode = isRecord(params) && typeof params['code'] === 'string' ? [params['code']] : [];
      return { codes: [String(i.code), ...paramCode], message: i.message };
    });
}

function expectFieldError(schema: z.ZodType, value: unknown, field: string, code: string, message: string): void {
  const issues = fieldIssues(schema, value, field);
  expect(issues.length, `${field}: the schema passed ${JSON.stringify(value)}`).toBeGreaterThan(0);
  expect(
    issues.some((i) => i.codes.includes(code)),
    `${field}: no issue with code ${code}; issues: ${JSON.stringify(issues)}`,
  ).toBe(true);
  expect(issues.find((i) => i.codes.includes(code))?.message).toBe(message);
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const generatedDir = join(repoRoot, 'apps/web/src/shared/api/generated');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

const capitalized = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------------------------
// К1

describe('К1: the routes, PAYMENT_METHODS, the codes and the limits in packages/shared', () => {
  test('К1: POST /files/upload-url is in the registry: write, Idempotency-Key, 200, module files', () => {
    const r = registryRoute('POST', UPLOAD_URL_PATH);
    expect(r.access).toBe('write'); // "Какво правим": POST
    expect(r.idempotencyKey).toBe(true); // "Трите POST маршрута искат заглавка Idempotency-Key"
    expect(r.status ?? 201).toBe(200); // "Връща: 200: fileId, uploadUrl ..."
    expect(r.module).toBe('files'); // ADR-011: files owns `files`; ADR-002 §9 "Файлове"
    expect([...r.errors]).toEqual(expect.arrayContaining(['VALIDATION_FAILED', 'STORAGE_NOT_CONFIGURED'])); // the tables
  });

  test('К1: POST /documents is in the registry: write, Idempotency-Key, 202, module documents, FILE_* errors', () => {
    const r = registryRoute('POST', DOCUMENTS_PATH);
    expect(r.access).toBe('write');
    expect(r.idempotencyKey).toBe(true); // "Трите POST маршрута искат заглавка Idempotency-Key"
    expect(r.status).toBe(202); // "Връща: 202: documentId, jobId"; ADR-002 §9 "пуска разчитане, 202"
    expect(r.module).toBe('documents'); // ADR-011: documents owns `documents` and `documents.extract`
    expect([...r.errors]).toEqual(
      expect.arrayContaining([
        'VALIDATION_FAILED', // "Грешките по поле идват като 400 VALIDATION_FAILED"
        'FILE_NOT_UPLOADED', // the table of codes: 422
        'FILE_ALREADY_HAS_DOCUMENT', // the table of codes: 409
        'STORAGE_NOT_CONFIGURED', // "тук само се изброяват като възможни отговори на трите маршрута"
      ]),
    );
  });

  test('К1: POST /documents/manual is in the registry: write, Idempotency-Key, 201, module documents', () => {
    const r = registryRoute('POST', MANUAL_PATH);
    expect(r.access).toBe('write');
    expect(r.idempotencyKey).toBe(true); // "Трите POST маршрута искат заглавка Idempotency-Key"
    expect(r.status ?? 201).toBe(201); // "Връща: 201: documentId"
    expect(r.module).toBe('documents'); // Agent notes: the document of a manual expense is a document
    expect([...r.errors]).toEqual(expect.arrayContaining(['VALIDATION_FAILED', 'STORAGE_NOT_CONFIGURED']));
  });

  test('К1: the three routes list the file errors of INV-115 (not found and storage not configured)', () => {
    for (const path of [UPLOAD_URL_PATH, DOCUMENTS_PATH, MANUAL_PATH]) {
      const errors: readonly string[] = registryRoute('POST', path).errors;
      // "FILE_NOT_FOUND (404) и STORAGE_NOT_CONFIGURED (503) ... се изброяват като възможни отговори на трите маршрута";
      // the INV-115 file route answers a missing file with NOT_FOUND, so either name is the 404 of a file.
      expect(errors.includes('FILE_NOT_FOUND') || errors.includes('NOT_FOUND'), `${path}: no 404 of a file`).toBe(true);
      expect(errors, path).toContain('STORAGE_NOT_CONFIGURED');
    }
  });

  test('К1: each route has a response schema; the answers of the task pass them', () => {
    // "Връща" of the task: 200 fileId, uploadUrl or empty, alreadyUploaded, documentId or empty.
    const upload = registryRoute('POST', UPLOAD_URL_PATH).response;
    expect(
      upload.safeParse({ fileId: FILE_ID, uploadUrl: 'https://storage.example.supabase.co/upload/sign/files/x?token=t', alreadyUploaded: false, documentId: null }).success,
    ).toBe(true);
    expect(upload.safeParse({ fileId: FILE_ID, uploadUrl: null, alreadyUploaded: true, documentId: JOB_ID }).success).toBe(true);
    expect(upload.safeParse({ fileId: FILE_ID, uploadUrl: null, alreadyUploaded: 'yes', documentId: null }).success).toBe(false);
    // 202: documentId, jobId
    const documents = registryRoute('POST', DOCUMENTS_PATH).response;
    expect(documents.safeParse({ documentId: FILE_ID, jobId: JOB_ID }).success).toBe(true);
    expect(documents.safeParse({ documentId: FILE_ID }).success).toBe(false);
    // 201: documentId ("Затова POST /documents/manual връща само documentId")
    const manual = registryRoute('POST', MANUAL_PATH).response;
    expect(manual.safeParse({ documentId: FILE_ID }).success).toBe(true);
    expect(manual.safeParse({ documentId: 'not-an-id' }).success).toBe(false);
  });

  test('К1: PAYMENT_METHODS is card, cash, bank', () => {
    const methods: unknown = Object.entries(shared).find(([name]) => name === 'PAYMENT_METHODS')?.[1];
    expect(methods, '@invoicely/shared exports no PAYMENT_METHODS').toEqual(['card', 'cash', 'bank']); // К1
  });

  test('К1: ERROR_CODES has the seven codes of the table, with their HTTP status', () => {
    expect([...ERROR_CODES]).toEqual(
      expect.arrayContaining([
        'UNSUPPORTED_FILE_TYPE',
        'FILE_TOO_LARGE',
        'FILE_EMPTY',
        'DATE_IN_FUTURE',
        'DESCRIPTION_TOO_SHORT',
        'FILE_NOT_UPLOADED',
        'FILE_ALREADY_HAS_DOCUMENT',
      ]), // К1 "седемте кода от таблицата"
    );
    const status: Readonly<Record<string, number>> = ERROR_STATUS;
    expect(status['UNSUPPORTED_FILE_TYPE']).toBe(400); // the table of codes
    expect(status['FILE_TOO_LARGE']).toBe(400);
    expect(status['FILE_EMPTY']).toBe(400);
    expect(status['DATE_IN_FUTURE']).toBe(400);
    expect(status['DESCRIPTION_TOO_SHORT']).toBe(400);
    expect(status['FILE_NOT_UPLOADED']).toBe(422);
    expect(status['FILE_ALREADY_HAS_DOCUMENT']).toBe(409);
  });

  test('К1: 20 MB (20971520), the three file types and 50 files at once are exported from @invoicely/shared', () => {
    const values = Object.values(shared);
    expect(values, 'no export equal to 20971520 (20 MB)').toContain(20971520); // the table: "от 1 до 20 971 520 (20 MB)"
    expect(values, 'no export equal to 50 (files at once)').toContain(50); // К1 "най-много 50 файла наведнъж"
    const types = ['application/pdf', 'image/jpeg', 'image/png']; // the table: mime
    const found = values.some(
      (v) => Array.isArray(v) && v.length === types.length && types.every((t) => v.includes(t)),
    );
    expect(found, 'no exported list of exactly application/pdf, image/jpeg, image/png').toBe(true);
  });

  test('К1: direction is DOCUMENT_DIRECTIONS of INV-104; no second list', () => {
    expect([...DOCUMENT_DIRECTIONS]).toEqual(['incoming', 'outgoing']); // INV-104
    for (const direction of DOCUMENT_DIRECTIONS) {
      expect(documentsSchema().safeParse({ fileId: FILE_ID, direction }).success, direction).toBe(true);
    }
    expect(documentsSchema().safeParse({ fileId: FILE_ID, direction: 'purchase' }).success).toBe(false);
    expect(documentsSchema().safeParse({ fileId: FILE_ID, direction: 'INCOMING' }).success).toBe(false);
    // "или празно („Разпознай сам“)": without direction it passes
    expect(documentsSchema().safeParse({ fileId: FILE_ID }).success).toBe(true);
    // no export other than DOCUMENT_DIRECTIONS is exactly ['incoming', 'outgoing']
    const lists = Object.entries(shared).filter(
      ([, v]) => Array.isArray(v) && v.length === 2 && v.includes('incoming') && v.includes('outgoing'),
    );
    expect(lists.map(([name]) => name)).toEqual(['DOCUMENT_DIRECTIONS']); // К1 "втори списък няма"
  });

  test('Полета: POST /documents asks for fileId as an id', () => {
    expect(documentsSchema().safeParse({ direction: 'incoming' }).success).toBe(false); // "fileId | да за POST /documents"
    expect(documentsSchema().safeParse({ fileId: 'faktura-telekom.pdf' }).success).toBe(false); // "id от upload-url"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К2

describe('К2: the request schema of POST /files/upload-url', () => {
  test('К2: the example of the table passes, and so do JPG and PNG', () => {
    expect(uploadUrlSchema().safeParse(UPLOAD_EXAMPLE).success).toBe(true); // the table "Пример"
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, originalName: 'snimka.jpg', mime: 'image/jpeg' }).success).toBe(true);
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, originalName: 'snimka.png', mime: 'image/png' }).success).toBe(true);
  });

  test('К2: belezhka.txt as text/plain is refused with UNSUPPORTED_FILE_TYPE on mime', () => {
    const txt = { originalName: 'belezhka.txt', mime: 'text/plain', sizeBytes: 12, sha256: SHA256_FAKTURA }; // К2
    expectFieldError(uploadUrlSchema(), txt, 'mime', 'UNSUPPORTED_FILE_TYPE', MSG_UNSUPPORTED); // К2; the table of codes
  });

  test('К2: sizeBytes 20971521 gives FILE_TOO_LARGE', () => {
    expectFieldError(uploadUrlSchema(), { ...UPLOAD_EXAMPLE, sizeBytes: 20971521 }, 'sizeBytes', 'FILE_TOO_LARGE', MSG_TOO_LARGE); // К2
  });

  test('К2: sizeBytes 0 gives FILE_EMPTY', () => {
    expectFieldError(uploadUrlSchema(), { ...UPLOAD_EXAMPLE, sizeBytes: 0 }, 'sizeBytes', 'FILE_EMPTY', MSG_EMPTY); // К2
  });

  test('К2: sizeBytes 20971520 and 1 pass (the bounds "от 1 до 20 971 520")', () => {
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, sizeBytes: 20971520 }).success).toBe(true); // the table
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, sizeBytes: 1 }).success).toBe(true); // the table
  });

  test('К2: sha256 with 63 characters is refused', () => {
    const issues = fieldIssues(uploadUrlSchema(), { ...UPLOAD_EXAMPLE, sha256: SHA256_FAKTURA.slice(0, 63) }, 'sha256');
    expect(issues.length).toBeGreaterThan(0); // К2
  });

  test('Полета: sha256 with 65 characters or upper case letters is refused', () => {
    expect(fieldIssues(uploadUrlSchema(), { ...UPLOAD_EXAMPLE, sha256: `${SHA256_FAKTURA}0` }, 'sha256').length).toBeGreaterThan(0);
    // the table: "малки букви"
    expect(fieldIssues(uploadUrlSchema(), { ...UPLOAD_EXAMPLE, sha256: SHA256_FAKTURA.toUpperCase() }, 'sha256').length).toBeGreaterThan(0);
  });

  test('Полета: originalName is 1 to 255 characters; every field is required', () => {
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, originalName: `${'a'.repeat(251)}.pdf` }).success).toBe(true); // 255
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, originalName: `${'a'.repeat(252)}.pdf` }).success).toBe(false); // 256
    expect(uploadUrlSchema().safeParse({ ...UPLOAD_EXAMPLE, originalName: '' }).success).toBe(false);
    for (const field of Object.keys(UPLOAD_EXAMPLE)) {
      const without = Object.fromEntries(Object.entries(UPLOAD_EXAMPLE).filter(([k]) => k !== field));
      const messages = fieldIssues(uploadUrlSchema(), without, field).map((i) => i.message);
      expect(messages, `${field} without a value`).toContain(MSG_REQUIRED); // "Празно задължително поле ... „Задължително поле“"
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К3

describe('К3: the request schema of POST /documents/manual, with today 01.12.2026', () => {
  function today(moment: string): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(moment));
  }

  test('К3: the valid example of the table passes', () => {
    today(TODAY_SOFIA_MORNING);
    expect(manualSchema().safeParse(MANUAL_EXAMPLE).success).toBe(true); // К3 "Валидният пример от таблицата минава"
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, fileId: FILE_ID }).success).toBe(true); // "fileId | по избор за manual"
  });

  test('К3: description „Кафе“ (4 characters) gives DESCRIPTION_TOO_SHORT', () => {
    today(TODAY_SOFIA_MORNING);
    const value = { ...MANUAL_EXAMPLE, description: 'Кафе' }; // К3
    expectFieldError(manualSchema(), value, 'description', 'DESCRIPTION_TOO_SHORT', MSG_DESCRIPTION_SHORT); // К3; the table of codes
  });

  test('К3: issue date 2026-12-02 gives DATE_IN_FUTURE', () => {
    today(TODAY_SOFIA_MORNING);
    const value = { ...MANUAL_EXAMPLE, issueDate: '2026-12-02' }; // К3 "дата 02.12.2026 при днес 01.12.2026"
    expectFieldError(manualSchema(), value, 'issueDate', 'DATE_IN_FUTURE', MSG_DATE_IN_FUTURE); // К3
  });

  test('К3: without grossCents the schema answers „Задължително поле“ for the amount', () => {
    today(TODAY_SOFIA_MORNING);
    const value = Object.fromEntries(Object.entries(MANUAL_EXAMPLE).filter(([k]) => k !== 'grossCents')); // К3 "без сума"
    expect(fieldIssues(manualSchema(), value, 'grossCents').map((i) => i.message)).toContain(MSG_REQUIRED); // К3
  });

  test('К3: today is the date in Sofia: at 00:30 on 01.12.2026 Sofia time (22:30 UTC on 30.11) 2026-12-01 passes', () => {
    today('2026-11-30T22:30:00Z'); // ADR-001 §6 todaySofia: 01.12.2026, 00:30 in Sofia
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, issueDate: '2026-12-01' }).success).toBe(true); // "не в бъдещето"
    expectFieldError(manualSchema(), { ...MANUAL_EXAMPLE, issueDate: '2026-12-02' }, 'issueDate', 'DATE_IN_FUTURE', MSG_DATE_IN_FUTURE);
  });

  test('К3: today is the date in Sofia: at 23:30 on 01.12.2026 Sofia time 2026-12-02 is still in the future', () => {
    today('2026-12-01T21:30:00Z'); // 01.12.2026, 23:30 in Sofia
    expectFieldError(manualSchema(), { ...MANUAL_EXAMPLE, issueDate: '2026-12-02' }, 'issueDate', 'DATE_IN_FUTURE', MSG_DATE_IN_FUTURE);
  });

  test('Полета: description is 10 to 500 characters after trimming the ends', () => {
    today(TODAY_SOFIA_MORNING);
    // "10 до 500 знака след махане на интервалите в краищата"
    expectFieldError(manualSchema(), { ...MANUAL_EXAMPLE, description: '     Кафе      ' }, 'description', 'DESCRIPTION_TOO_SHORT', MSG_DESCRIPTION_SHORT);
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, description: 'Кафе и вода' }).success).toBe(true); // 11 characters
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, description: 'я'.repeat(500) }).success).toBe(true);
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, description: 'я'.repeat(501) }).success).toBe(false);
  });

  test('Полета: grossCents is a whole number above 0, the currency only EUR, paymentMethod card, cash or bank', () => {
    today(TODAY_SOFIA_MORNING);
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, grossCents: 0 }).success).toBe(false); // "цяло число над 0"
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, grossCents: -2793 }).success).toBe(false);
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, grossCents: 27.93 }).success).toBe(false); // ADR-002 §8 cents
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, currency: 'USD' }).success).toBe(false); // "само EUR"
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, currency: 'BGN' }).success).toBe(false); // no lev
    for (const paymentMethod of ['card', 'cash', 'bank']) {
      expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, paymentMethod }).success, paymentMethod).toBe(true);
    }
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, paymentMethod: 'crypto' }).success).toBe(false);
    expect(manualSchema().safeParse({ ...MANUAL_EXAMPLE, issueDate: '28.11.2026' }).success).toBe(false); // "YYYY-MM-DD"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К4

interface OpenApiParameter {
  name?: string;
  in?: string;
  required?: boolean;
}

function openApiOperation(path: string, method: string): Record<string, unknown> | undefined {
  const doc = JSON.parse(readFileSync(join(repoRoot, 'packages/shared/openapi.json'), 'utf8')) as {
    paths?: Record<string, Record<string, Record<string, unknown>>>;
  };
  return doc.paths?.[`/api/v1${path}`]?.[method];
}

describe('К4: openapi.json and the generated client after pnpm contract:build', () => {
  test.each([
    [UPLOAD_URL_PATH, '200'],
    [DOCUMENTS_PATH, '202'],
    [MANUAL_PATH, '201'],
  ])('К4: openapi.json has POST %s with its schemas and the Idempotency-Key header as required', (path, success) => {
    const op = openApiOperation(path, 'post');
    expect(op, `openapi.json has no POST /api/v1${path}`).toBeDefined(); // К4
    expect(op?.['requestBody'], 'no request schema').toBeDefined(); // К4 "със схемите им"
    const responses = isRecord(op?.['responses']) ? op['responses'] : {};
    expect(responses[success], `no ${success} answer`).toBeDefined(); // К4; "Връща"
    const params = Array.isArray(op?.['parameters']) ? (op['parameters'] as OpenApiParameter[]) : [];
    const key = params.find((p) => p.name === 'Idempotency-Key');
    expect(key?.in).toBe('header'); // К4
    expect(key?.required).toBe(true); // К4 "като задължителна"
  });

  test('К4: openapi.json has GET /jobs/{jobId}', () => {
    expect(openApiOperation(JOB_PATH, 'get'), `openapi.json has no GET /api/v1${JOB_PATH}`).toBeDefined(); // К5, К4
  });

  test('К4: generated/ has a function and a hook for each of the three routes', () => {
    const files = filesUnder(generatedDir).filter((f) => /\.tsx?$/.test(f));
    const texts = files.map((f) => readFileSync(f, 'utf8'));
    for (const path of [UPLOAD_URL_PATH, DOCUMENTS_PATH, MANUAL_PATH]) {
      const r = registryRoute('POST', path);
      const fn = new RegExp(`export\\s+(?:const|(?:async\\s+)?function)\\s+${r.name}\\b`);
      const hook = new RegExp(`export\\s+(?:const|function)\\s+use${capitalized(r.name)}\\b`);
      expect(texts.some((t) => fn.test(t)), `no generated function ${r.name} for POST ${path}`).toBe(true); // К4
      expect(texts.some((t) => hook.test(t)), `no generated hook use${capitalized(r.name)} for POST ${path}`).toBe(true); // К4
    }
  });

  test('К4: a second contract:build changes no file (contract:check passes on the committed files)', () => {
    const r = spawnSync(
      process.execPath,
      ['--experimental-strip-types', '--no-warnings=ExperimentalWarning', 'packages/shared/scripts/contract.ts', 'check'],
      { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    expect(r.status, `contract:check failed:\n${r.stdout}\n${r.stderr}`).toBe(0); // К4 "Второ пускане не променя файлове"
  }, 180_000);
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: GET /jobs/{jobId} in the registry', () => {
  test('К5: GET /companies/{companyId}/jobs/{jobId} is a read route without Idempotency-Key', () => {
    const r = registryRoute('GET', JOB_PATH); // К5: M1 has it only as a route of ADR-002 §8, so this task registers it
    expect(r.access).toBe('read');
    expect(r.idempotencyKey).toBe(false); // ADR-002 §8: the key is for POST
    expect(r.params?.safeParse({ companyId: COMPANY_ID, jobId: JOB_ID }).success).toBe(true); // "jobId" is an id
  });

  // The shape of the answer (status, progress, result with documentId and documentStatus, error) is checked against the
  // answers of the mock in apps/web/src/shared/api/mocks/document-upload.test.ts.

  test('К5: GET /jobs/{jobId} is not left in the M1 exceptions of the contract check', () => {
    const text = readFileSync(join(repoRoot, 'apps/api/src/common/contract/index.ts'), 'utf8');
    expect(text).not.toMatch(/'GET \/api\/v1\/companies\/\{companyId\}\/jobs\/\{jobId\}'/); // К5 "го маха от изключенията"
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К12: "Когато сравня клона с main, тогава промени има само в packages/shared/**, apps/web/src/shared/api/** и
// README.md; нова зависимост не е добавена." Compares the INV-133 branch with main; skipped on other branches.

function git(args: string[], cwd: string = repoRoot): string | null {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function branchName(): string {
  return process.env['GITHUB_HEAD_REF'] ?? git(['rev-parse', '--abbrev-ref', 'HEAD']) ?? '';
}

// Yoan's rule of 01.12.2026: on the branch of INV-133 a missing main is fetched once; when there is still no base to
// compare with, К12 fails instead of being skipped.
// CI (run 46616604033) checks out the merge commit of the PR (GITHUB_REF refs/pull/N/merge) one commit deep: fetching
// only `main` leaves HEAD without parents, so `git merge-base` finds nothing. In a shallow checkout the fetch also asks
// for the ref of HEAD and drops the depth (`--unshallow`), so HEAD reaches main again.
function mainBase(): string {
  const find = () => ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])).find((b) => b);
  let base = find();
  if (!base) {
    const shallow = git(['rev-parse', '--is-shallow-repository']) === 'true';
    const headRef = process.env['GITHUB_REF'];
    const refspecs = [
      '+refs/heads/main:refs/remotes/origin/main',
      ...(headRef?.startsWith('refs/') ? [`+${headRef}:refs/remotes/origin/ci-head`] : []),
    ];
    git(['fetch', '--no-tags', ...(shallow ? ['--unshallow'] : []), 'origin', ...refspecs]);
    base = find();
  }
  if (base) return base;
  throw new Error('К12: няма origin/main за сравнение след git fetch на main (и на историята на HEAD в CI)');
}

const ALLOWED = [/^packages\/shared\//, /^apps\/web\/src\/shared\/api\//, /^README\.md$/]; // К12
// CLAUDE.md "Secret scan" (3): a line of .gitleaksignore is allowed in every task.
const GITLEAKS_IGNORE = '.gitleaksignore';
const isInv133 = () => /^inv-133-/i.test(branchName());
const ONLY_INV_133 = 'важи само на клона на INV-133'; // Yoan, 01.12.2026

function dependenciesOf(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  const pkg = JSON.parse(text) as Record<string, unknown>;
  const pick = (k: string) => (isRecord(pkg[k]) ? pkg[k] : {});
  return { dependencies: pick('dependencies'), devDependencies: pick('devDependencies'), peerDependencies: pick('peerDependencies') };
}

describe('К12: the branch changes only the contract, the client of the web and README', () => {
  test('К12: every file changed against main is in packages/shared/**, apps/web/src/shared/api/** or README.md', (ctx) => {
    if (!isInv133()) {
      ctx.skip(ONLY_INV_133);
      return;
    }
    const base = mainBase();
    const tracked = (git(['diff', '--name-only', '--no-renames', base]) ?? '').split('\n');
    const untracked = (git(['ls-files', '-o', '--exclude-standard']) ?? '').split('\n');
    const changed = [...tracked, ...untracked].filter((f) => f !== '');
    const outside = changed.filter((f) => f !== GITLEAKS_IGNORE && !ALLOWED.some((re) => re.test(f)));
    expect(outside).toEqual([]); // К12
  });

  test('К12: no new dependency: the package.json files under the allowed paths keep their dependencies', (ctx) => {
    if (!isInv133()) {
      ctx.skip(ONLY_INV_133);
      return;
    }
    const base = mainBase();
    for (const file of ['packages/shared/package.json', 'package.json', 'apps/web/package.json']) {
      const before = dependenciesOf(git(['show', `${base}:${file}`]));
      const now = dependenciesOf(readFileSync(join(repoRoot, file), 'utf8'));
      expect(now, file).toEqual(before); // К12 "нова зависимост не е добавена"
    }
  });
});
