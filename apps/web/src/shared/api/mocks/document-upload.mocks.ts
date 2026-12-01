import {
  type DocumentAccepted,
  FILE_ALREADY_HAS_DOCUMENT_MESSAGE,
  FILE_TOO_LARGE_MESSAGE,
  type FieldError,
  type FileUploadUrl,
  type Job,
  type JobStatus,
  STORAGE_NOT_CONFIGURED_MESSAGE,
  UNSUPPORTED_FILE_TYPE_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
  createDocumentRequestSchema,
  fieldErrorsOf,
  fileUploadUrlRequestSchema,
  jobParamsSchema,
} from '@invoicely/shared';
import { http, HttpResponse, type HttpHandler } from 'msw';
import { documentMockIds } from './document';

// The mocks of the upload of a document (INV-133): POST /files/upload-url, the PUT of the file on the signed address,
// POST /documents and GET /jobs/{jobId} for the extraction. Made-up data: the invoice № 0000004512 of „Телеком Тест
// ЕАД“ to „Примерна Фирма ЕООД“ (ЕИК 999000113), uploaded as faktura-telekom.pdf.
//
// Without settings a new file gets a new fileId and an address; the PUT passes; POST /documents answers 202; the job of
// the extraction answers queued, running, then succeeded with the document "review". A test picks a variant by name
// from `documentUploadVariants` and puts it in front of the common list (`mockServer.use(...variant)`).

// The made-up signed address of Storage (ADR-002 §13); the PUT of the browser goes here, not to the api.
export const STORAGE_ORIGIN = 'https://storage.example.supabase.co/';
const STORAGE_UPLOAD = `${STORAGE_ORIGIN}storage/v1/object/upload/sign/files`;

// The document of the invoice of „Телеком Тест ЕАД“ (mocks/document.ts, INV-116), which the file of the variants
// "already uploaded" belongs to: GET /documents/{id} of the mocks finds it.
const TELEKOM_INVOICE_DOCUMENT_ID = documentMockIds.reviewDone;
const TELEKOM_FILE_ID = '0193e4f0-2b3c-7d4e-8f50-6a7b8c9d0e12';

// The statuses a job answers on its successive GETs; the last one stays.
const SUCCEEDING: readonly JobStatus[] = ['queued', 'running', 'succeeded'];
const FAILING: readonly JobStatus[] = ['queued', 'running', 'failed'];

interface MockJob {
  readonly documentId: string;
  readonly statuses: readonly JobStatus[];
  reads: number;
}

// The jobs the mock of POST /documents made, by jobId.
const jobs = new Map<string, MockJob>();

const UPLOAD_URL = '*/api/v1/companies/:companyId/files/upload-url';
const DOCUMENTS = '*/api/v1/companies/:companyId/documents';
const JOB = '*/api/v1/companies/:companyId/jobs/:jobId';

function errorAnswer(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

export function validationFailed(fields: readonly FieldError[]) {
  return errorAnswer(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, { fields });
}

// ADR-002 §8: every POST of these routes asks for Idempotency-Key. Also used by document-manual.mocks.ts.
export function withoutKey(request: Request) {
  if (request.headers.get('Idempotency-Key')) return null;
  return errorAnswer(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Липсва заглавката Idempotency-Key');
}

async function bodyOf(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

function uploadAnswer(answer: FileUploadUrl) {
  return HttpResponse.json(answer);
}

function createJob(documentId: string, statuses: readonly JobStatus[]): DocumentAccepted {
  const jobId = crypto.randomUUID();
  jobs.set(jobId, { documentId, statuses, reads: 0 });
  return { documentId, jobId };
}

// POST /documents with the given course of the extraction.
function documentsHandler(statuses: readonly JobStatus[]) {
  return http.post(DOCUMENTS, async ({ request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const body = await bodyOf(request);
    const input = createDocumentRequestSchema.safeParse(body);
    if (!input.success) return validationFailed(fieldErrorsOf(input.error.issues, body));
    return HttpResponse.json(createJob(crypto.randomUUID(), statuses), { status: 202 });
  });
}

// One field error of upload-url, as the api answers it.
function uploadFieldError(field: FieldError) {
  return http.post(UPLOAD_URL, ({ request }) => withoutKey(request) ?? validationFailed([field]));
}

// The file is already in the company (same sha256, ADR-003 §6): the first record, nothing to upload.
function alreadyUploaded(documentId: string | null) {
  return http.post(UPLOAD_URL, ({ request }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    return uploadAnswer({ fileId: TELEKOM_FILE_ID, uploadUrl: null, alreadyUploaded: true, documentId });
  });
}

export const documentUploadHandlers: readonly HttpHandler[] = [
  http.post(UPLOAD_URL, async ({ request, params }) => {
    const missing = withoutKey(request);
    if (missing !== null) return missing;
    const body = await bodyOf(request);
    const input = fileUploadUrlRequestSchema.safeParse(body);
    if (!input.success) return validationFailed(fieldErrorsOf(input.error.issues, body));
    const fileId = crypto.randomUUID();
    const companyId = encodeURIComponent(String(params['companyId']));
    return uploadAnswer({
      fileId,
      uploadUrl: `${STORAGE_UPLOAD}/${companyId}/${fileId}?token=mock`,
      alreadyUploaded: false,
      documentId: null,
    });
  }),

  // The PUT of the file on the signed address of Storage.
  http.put(`${STORAGE_UPLOAD}/*`, () => HttpResponse.json({ Key: 'files' })),

  documentsHandler(SUCCEEDING),

  http.get(JOB, ({ params }) => {
    const path = jobParamsSchema.safeParse(params);
    if (!path.success) return validationFailed(fieldErrorsOf(path.error.issues, params));
    const job = jobs.get(path.data.jobId);
    if (job === undefined) return errorAnswer(404, 'NOT_FOUND', 'Операцията не е намерена');
    const status = job.statuses[Math.min(job.reads, job.statuses.length - 1)] ?? 'queued';
    job.reads += 1;
    const answer: Job = {
      jobId: path.data.jobId,
      status,
      progress: status === 'running' ? { done: 0, total: 1 } : null,
      result: status === 'succeeded' ? { documentId: job.documentId, documentStatus: 'review' } : null,
      error:
        status === 'failed'
          ? { code: 'INTERNAL_ERROR', message: 'Документът не беше разчетен автоматично. Въведи полетата ръчно.' }
          : null,
    };
    return HttpResponse.json(answer);
  }),
];

// The variants by name (К7): each is put in front of the common list.
export const documentUploadVariants: Readonly<Record<string, readonly HttpHandler[]>> = {
  'already-uploaded-with-document': [alreadyUploaded(TELEKOM_INVOICE_DOCUMENT_ID)],
  'already-uploaded-without-document': [alreadyUploaded(null)],
  'unsupported-file-type': [
    uploadFieldError({ path: 'mime', code: 'UNSUPPORTED_FILE_TYPE', message: UNSUPPORTED_FILE_TYPE_MESSAGE }),
  ],
  'file-too-large': [uploadFieldError({ path: 'sizeBytes', code: 'FILE_TOO_LARGE', message: FILE_TOO_LARGE_MESSAGE })],
  'file-already-has-document': [
    http.post(DOCUMENTS, ({ request }) => {
      const missing = withoutKey(request);
      if (missing !== null) return missing;
      return errorAnswer(409, 'FILE_ALREADY_HAS_DOCUMENT', FILE_ALREADY_HAS_DOCUMENT_MESSAGE, {
        documentId: TELEKOM_INVOICE_DOCUMENT_ID,
      });
    }),
  ],
  'storage-not-configured': [
    http.post(UPLOAD_URL, () => errorAnswer(503, 'STORAGE_NOT_CONFIGURED', STORAGE_NOT_CONFIGURED_MESSAGE)),
  ],
  'upload-put-fails': [
    http.put(`${STORAGE_UPLOAD}/*`, () => HttpResponse.json({ message: 'upload failed' }, { status: 500 })),
  ],
  'extraction-failed': [documentsHandler(FAILING)],
};
