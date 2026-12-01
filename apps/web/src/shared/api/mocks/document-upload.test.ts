// INV-133 К5 (the answer of GET /jobs/{jobId} for an extraction), К6 (the mocks of the upload without settings), К7
// (the named variants) and К9 (every answer passes the zod schema of its route; errors in the format of ADR-002 §8).
// The registry and the schemas are tested in packages/shared/src/api/document-upload.test.ts; К10 and К11 in
// document-mocks-registry.test.ts.
//
// Contract this test assumes (the task names the behaviour, not the exports; say so in the PR if it differs, and the
// test author decides):
// - The mocks are in `mocks/document-upload.mocks.ts` (INV-106: one file per resource, `<resource>.mocks.ts`; the task
//   calls it `mocks/document-upload.ts`), listed in handlers.ts under the resource `document-upload`, so `handlers`
//   (the common list) answers them "без настройка" (К6).
// - The file exports `documentUploadVariants`: variant name -> MSW handlers that a test puts in front of the common list
//   (as `mockServer.use(...variant)` does). The names (К7):
//     'already-uploaded-with-document', 'already-uploaded-without-document', 'unsupported-file-type', 'file-too-large',
//     'file-already-has-document', 'storage-not-configured', 'upload-put-fails', 'extraction-failed'.
// - "или празно" in the answer of upload-url is null: an already uploaded file has `uploadUrl: null`.
// - `uploadUrl` is an absolute address (the signed Storage address of ADR-002 §13), which the mock of `PUT` answers.
// - The mock of GET /jobs/{jobId} keeps the state of each job: three GETs of a new job answer queued, running,
//   succeeded; the result of `succeeded` is the document of the POST /documents that made the job.
// - The field errors come as 400 VALIDATION_FAILED with `details.fields` [{ path, code, message }] (ADR-001 §11).
import { getResponse, type HttpHandler } from 'msw';
import { describe, expect, test } from 'vitest';
import { DOCUMENT_STATUSES, responseIssues, routes, type ApiRoute } from '@invoicely/shared';
import { apiBaseUrl } from '../../../config';
import { documentMockIds } from './document';
import { documentUploadVariants } from './document-upload.mocks';
import { handlers } from './handlers';

const UPLOAD_URL_PATH = '/companies/{companyId}/files/upload-url'; // "Какво правим": POST /files/upload-url
const DOCUMENTS_PATH = '/companies/{companyId}/documents'; // POST /documents
const JOB_PATH = '/companies/{companyId}/jobs/{jobId}'; // GET /jobs/{jobId} (от M1)

// The texts of the task's table of codes.
const MSG_UNSUPPORTED = 'Форматът не се поддържа. Качи PDF, JPG или PNG.';
const MSG_TOO_LARGE = 'Файлът е над 20 MB.';
const MSG_ALREADY_HAS_DOCUMENT = 'Този файл вече е качен';
const MSG_STORAGE = 'Файловете не са настроени. Опитай по-късно.'; // INV-115, quoted in the task

// Made-up companies (UUID v7), one per test, so the state of one test does not leak into another.
const company = (n: number) => `0193e6b2-4d5e-7f60-8a7b-8c9d0e1f2a${String(30 + n)}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 64 lowercase hex characters (the table of fields: "64 шестнадесетични знака, малки букви").
const SHA_TELEKOM = '9f2c4e1a7b3d5f6082a4c6e8b0d2f4a69f2c4e1a7b3d5f6082a4c6e8b0d2f4a6'; // gitleaks:allow (a made-up digest)
const SHA_OTHER = '1b7e3a9c5d0f2e4a6c8b1d3f5e7a9c0b2d4f6e8a1c3e5b7d9f0a2c4e6b8d1f3a'; // gitleaks:allow (a made-up digest)

// The example of the table of fields (Agent notes: `faktura-telekom.pdf`).
const PDF_TELEKOM = { originalName: 'faktura-telekom.pdf', mime: 'application/pdf', sizeBytes: 48211, sha256: SHA_TELEKOM };

type Body = Record<string, unknown>;
interface Answer {
  readonly status: number;
  readonly body: unknown;
}

function isRecord(value: unknown): value is Body {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asRecord(value: unknown): Body {
  if (!isRecord(value)) throw new Error(`not an object: ${JSON.stringify(value)}`);
  return value;
}

function registryRoute(method: ApiRoute['method'], path: string): ApiRoute {
  const found = routes.find((r) => r.method === method && r.path === path);
  if (found === undefined) throw new Error(`no ${method} ${path} in the registry`);
  return found;
}

function variant(name: string): readonly HttpHandler[] {
  const found = Object.entries(documentUploadVariants).find(([n]) => n === name)?.[1];
  if (found === undefined) throw new Error(`mocks/document-upload has no variant "${name}"`);
  return found;
}

async function read(res: Response): Promise<Answer> {
  const text = await res.text();
  return { status: res.status, body: text === '' ? undefined : JSON.parse(text) };
}

async function callApi(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  extra: readonly HttpHandler[] = [],
): Promise<Answer> {
  const url = new URL(`/api/v1${path}`, apiBaseUrl).href;
  const headers: Record<string, string> = { 'Idempotency-Key': crypto.randomUUID() }; // "Трите POST маршрута искат ..."
  if (body !== undefined) headers['content-type'] = 'application/json';
  const init: RequestInit = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const res = await getResponse([...extra, ...handlers], new Request(url, init));
  if (res === undefined) throw new Error(`no mock answers ${method} ${url}`);
  return read(res);
}

async function putFile(uploadUrl: string, extra: readonly HttpHandler[] = []): Promise<Response> {
  const bytes = new TextEncoder().encode('%PDF-1.4\n% faktura 0000004512\n');
  const req = new Request(new URL(uploadUrl).href, { method: 'PUT', body: bytes, headers: { 'content-type': 'application/pdf' } });
  const res = await getResponse([...extra, ...handlers], req);
  if (res === undefined) throw new Error(`no mock answers PUT ${uploadUrl}`);
  return res;
}

const uploadUrl = (companyId: string, body: unknown, extra?: readonly HttpHandler[]) =>
  callApi('POST', `/companies/${companyId}/files/upload-url`, body, extra);
const createDocument = (companyId: string, body: unknown, extra?: readonly HttpHandler[]) =>
  callApi('POST', `/companies/${companyId}/documents`, body, extra);
const getJob = (companyId: string, jobId: string, extra?: readonly HttpHandler[]) =>
  callApi('GET', `/companies/${companyId}/jobs/${jobId}`, undefined, extra);

function expectContract(method: ApiRoute['method'], path: string, answer: Answer): void {
  expect(responseIssues(registryRoute(method, path), answer.status, answer.body)).toEqual([]); // К9
}

function fieldsOf(body: unknown): Body[] {
  const details = asRecord(asRecord(asRecord(body)['error'])['details']);
  const fields = details['fields'];
  if (!Array.isArray(fields)) throw new Error(`no details.fields in ${JSON.stringify(body)}`);
  return fields.filter(isRecord);
}

// The whole default flow: upload-url, PUT, POST /documents, three GETs of the job.
async function defaultFlow(companyId: string) {
  const upload = await uploadUrl(companyId, PDF_TELEKOM);
  const { fileId, uploadUrl: address } = asRecord(upload.body);
  const put = await putFile(String(address));
  const created = await createDocument(companyId, { fileId, direction: 'incoming' });
  const { documentId, jobId } = asRecord(created.body);
  const jobs: Answer[] = [];
  for (let i = 0; i < 3; i++) jobs.push(await getJob(companyId, String(jobId)));
  return { upload, put, created, documentId, jobId, jobs };
}

// ---------------------------------------------------------------------------------------------------------------
// К6

describe('К6: the mocks of document-upload without settings', () => {
  test('К6: upload-url answers 200 with a new fileId and an uploadUrl, not uploaded before, no document', async () => {
    const { status, body } = await uploadUrl(company(1), PDF_TELEKOM);
    expect(status).toBe(200); // "Връща: 200"
    const b = asRecord(body);
    expect(String(b['fileId'])).toMatch(UUID); // К6 "нов fileId"
    expect(() => new URL(String(b['uploadUrl']))).not.toThrow(); // К6 "и uploadUrl"
    expect(b['alreadyUploaded']).toBe(false); // К6 "нов"
    expect(b['documentId']).toBeNull(); // "documentId или празно"
  });

  test('К6: two different files get two different fileIds', async () => {
    const first = asRecord((await uploadUrl(company(2), PDF_TELEKOM)).body);
    const second = asRecord((await uploadUrl(company(2), { ...PDF_TELEKOM, originalName: 'kasov-bon.jpg', mime: 'image/jpeg', sha256: SHA_OTHER })).body);
    expect(second['fileId']).not.toBe(first['fileId']); // К6 "нов fileId"
  });

  test('К6: PUT on the uploadUrl passes', async () => {
    const { put } = await defaultFlow(company(3));
    expect(put.ok, `PUT answered ${put.status}`).toBe(true); // К6 "PUT на този адрес минава"
  });

  test('К6: POST /documents answers 202 with documentId and jobId', async () => {
    const { created } = await defaultFlow(company(4));
    expect(created.status).toBe(202); // К6
    const b = asRecord(created.body);
    expect(String(b['documentId'])).toMatch(UUID); // К6
    expect(String(b['jobId'])).toMatch(UUID); // К6
  });

  test('К6: GET /jobs/{jobId} answers queued, running, then succeeded with documentStatus "review"', async () => {
    const { jobs, documentId } = await defaultFlow(company(5));
    expect(jobs.map((j) => j.status)).toEqual([200, 200, 200]);
    expect(jobs.map((j) => asRecord(j.body)['status'])).toEqual(['queued', 'running', 'succeeded']); // К6 "поред"
    const result = asRecord(asRecord(jobs[2]?.body)['result']);
    expect(result['documentStatus']).toBe('review'); // К6; Agent notes: "статус „За преглед“"
    expect(result['documentId']).toBe(documentId); // К5: result is the document of the extraction
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К5

describe('К5: the answer of GET /jobs/{jobId} for an extraction', () => {
  test('К5: the succeeded job passes the schema of the route with result documentId and documentStatus', async () => {
    const { jobs } = await defaultFlow(company(6));
    for (const job of jobs) expectContract('GET', JOB_PATH, job); // К5 "status, progress, result, error"
    const result = asRecord(asRecord(jobs[2]?.body)['result']);
    expect(String(result['documentId'])).toMatch(UUID); // К5 "documentId"
    expect([...DOCUMENT_STATUSES]).toContain(result['documentStatus']); // К5 "documentStatus"
  });

  test('К5: the schema of the job refuses a status outside queued, running, succeeded, failed', async () => {
    const { jobs } = await defaultFlow(company(7));
    const succeeded = asRecord(jobs[2]?.body);
    // ADR-002 §8 "Дълги операции": `queued`, `running`, `succeeded` или `failed`.
    const issues = responseIssues(registryRoute('GET', JOB_PATH), 200, { ...succeeded, status: 'done' });
    expect(issues.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К7

describe('К7: the named variants of mocks/document-upload', () => {
  test('К7: already-uploaded-with-document: alreadyUploaded true, the documentId of the invoice, no uploadUrl', async () => {
    const answer = await uploadUrl(company(11), PDF_TELEKOM, variant('already-uploaded-with-document'));
    expect(answer.status).toBe(200);
    const b = asRecord(answer.body);
    expect(b['alreadyUploaded']).toBe(true); // К7
    expect(b['documentId']).toBe(documentMockIds.reviewDone); // К7 "documentId на фактурата от „Телеком Тест ЕАД“"
    expect(String(b['fileId'])).toMatch(UUID);
    expect(b['uploadUrl']).toBeNull(); // "uploadUrl или празно": nothing to upload
  });

  test('К7: already-uploaded-without-document: alreadyUploaded true, documentId empty', async () => {
    const answer = await uploadUrl(company(12), PDF_TELEKOM, variant('already-uploaded-without-document'));
    expect(answer.status).toBe(200);
    const b = asRecord(answer.body);
    expect(b['alreadyUploaded']).toBe(true); // К7 "вече качен файл без документ"
    expect(b['documentId']).toBeNull(); // К7
    expect(String(b['fileId'])).toMatch(UUID);
    expect(b['uploadUrl']).toBeNull();
  });

  test('К7: unsupported-file-type: 400 VALIDATION_FAILED, UNSUPPORTED_FILE_TYPE on mime', async () => {
    const txt = { originalName: 'belezhka.txt', mime: 'text/plain', sizeBytes: 12, sha256: SHA_OTHER }; // К2 example
    const answer = await uploadUrl(company(13), txt, variant('unsupported-file-type'));
    expect(answer.status).toBe(400); // the table of codes
    expect(asRecord(asRecord(answer.body)['error'])['code']).toBe('VALIDATION_FAILED'); // "Грешките по поле идват като 400 VALIDATION_FAILED"
    expect(fieldsOf(answer.body)).toContainEqual({ path: 'mime', code: 'UNSUPPORTED_FILE_TYPE', message: MSG_UNSUPPORTED }); // К7
  });

  test('К7: file-too-large: 400 VALIDATION_FAILED, FILE_TOO_LARGE on sizeBytes', async () => {
    const answer = await uploadUrl(company(14), { ...PDF_TELEKOM, sizeBytes: 20971521 }, variant('file-too-large'));
    expect(answer.status).toBe(400);
    expect(asRecord(asRecord(answer.body)['error'])['code']).toBe('VALIDATION_FAILED');
    expect(fieldsOf(answer.body)).toContainEqual({ path: 'sizeBytes', code: 'FILE_TOO_LARGE', message: MSG_TOO_LARGE }); // К7
  });

  test('К7: file-already-has-document: POST /documents answers 409 with details.documentId', async () => {
    const fileId = asRecord((await uploadUrl(company(15), PDF_TELEKOM)).body)['fileId'];
    const answer = await createDocument(company(15), { fileId }, variant('file-already-has-document'));
    expect(answer.status).toBe(409); // the table of codes
    const error = asRecord(asRecord(answer.body)['error']);
    expect(error['code']).toBe('FILE_ALREADY_HAS_DOCUMENT'); // К7
    expect(error['message']).toBe(MSG_ALREADY_HAS_DOCUMENT); // the table of codes
    expect(asRecord(error['details'])['documentId']).toBe(documentMockIds.reviewDone); // "(с details.documentId)"
  });

  test('К7: storage-not-configured: upload-url answers 503 STORAGE_NOT_CONFIGURED', async () => {
    const answer = await uploadUrl(company(16), PDF_TELEKOM, variant('storage-not-configured'));
    expect(answer.status).toBe(503); // INV-115: 503
    const error = asRecord(asRecord(answer.body)['error']);
    expect(error['code']).toBe('STORAGE_NOT_CONFIGURED'); // К7
    expect(error['message']).toBe(MSG_STORAGE); // "„Файловете не са настроени. Опитай по-късно.“"
  });

  test('К7: upload-put-fails: the PUT on the uploadUrl fails', async () => {
    const address = asRecord((await uploadUrl(company(17), PDF_TELEKOM)).body)['uploadUrl'];
    const put = await putFile(String(address), variant('upload-put-fails'));
    expect(put.ok, `PUT answered ${put.status}`).toBe(false); // К7 "PUT, който пада"
  });

  test('К7: extraction-failed: the job ends with failed and an error with code and message', async () => {
    const extra = variant('extraction-failed');
    const fileId = asRecord((await uploadUrl(company(18), PDF_TELEKOM)).body)['fileId'];
    const created = await createDocument(company(18), { fileId, direction: 'incoming' }, extra);
    expect(created.status).toBe(202);
    const jobId = String(asRecord(created.body)['jobId']);
    const seen: unknown[] = [];
    for (let i = 0; i < 5 && seen.at(-1) !== 'failed' && seen.at(-1) !== 'succeeded'; i++) {
      seen.push(asRecord((await getJob(company(18), jobId, extra)).body)['status']);
    }
    expect(seen.at(-1)).toBe('failed'); // К7 "разчитане, което свършва с failed"
    for (const s of seen.slice(0, -1)) expect(['queued', 'running']).toContain(s);
    const last = asRecord((await getJob(company(18), jobId, extra)).body);
    const error = asRecord(last['error']);
    expect(typeof error['code']).toBe('string'); // ADR-002 §8 "с ... error"; ADR-001 §11 "показва кода и съобщението"
    expect(typeof error['message']).toBe('string');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// К9

describe('К9: every answer of mocks/document-upload passes the schema of its route', () => {
  test('К9: the default flow: upload-url, POST /documents and the three job statuses', async () => {
    const { upload, created, jobs } = await defaultFlow(company(21));
    expectContract('POST', UPLOAD_URL_PATH, upload);
    expectContract('POST', DOCUMENTS_PATH, created);
    for (const job of jobs) expectContract('GET', JOB_PATH, job);
  });

  test.each([
    ['already-uploaded-with-document', PDF_TELEKOM],
    ['already-uploaded-without-document', PDF_TELEKOM],
    ['unsupported-file-type', { originalName: 'belezhka.txt', mime: 'text/plain', sizeBytes: 12, sha256: SHA_OTHER }],
    ['file-too-large', { ...PDF_TELEKOM, sizeBytes: 20971521 }],
    ['storage-not-configured', PDF_TELEKOM],
  ])('К9: the variant %s of upload-url passes the schema of POST /files/upload-url', async (name, body) => {
    expectContract('POST', UPLOAD_URL_PATH, await uploadUrl(company(22), body, variant(name)));
  });

  test('К9: the variant file-already-has-document passes the schema of POST /documents', async () => {
    const fileId = asRecord((await uploadUrl(company(23), PDF_TELEKOM)).body)['fileId'];
    expectContract('POST', DOCUMENTS_PATH, await createDocument(company(23), { fileId }, variant('file-already-has-document')));
  });

  test('К9: the variant extraction-failed passes the schema of POST /documents and GET /jobs/{jobId}', async () => {
    const extra = variant('extraction-failed');
    const fileId = asRecord((await uploadUrl(company(24), PDF_TELEKOM)).body)['fileId'];
    const created = await createDocument(company(24), { fileId }, extra);
    expectContract('POST', DOCUMENTS_PATH, created);
    const jobId = String(asRecord(created.body)['jobId']);
    for (let i = 0; i < 4; i++) expectContract('GET', JOB_PATH, await getJob(company(24), jobId, extra));
  });
});
