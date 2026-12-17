import type { PendingExpense, PendingExpenses, UploadedExpense } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mocks of the expenses: POST /companies/{companyId}/expenses and GET /companies/{companyId}/expenses/pending. In
// memory, by company. An uploaded file is „Сканира се“ for 3 seconds, then „Чака потвърждение“ with the image of its
// first page and nothing read, as the api without a key for the AI leaves it; a file of the same name and size is
// already there. One expense waits from the start, read in full.
const SCAN_MS = 3_000;
const VALID_FOR_MS = 5 * 60 * 1000;
const PAGE = { width: 1624, height: 2296 };
// A sheet with a few grey lines, as a picture of a page.
const PAGE_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 406 574"><rect width="406" height="574" fill="#fff"/><rect x="40" y="48" width="180" height="20" fill="#bbb"/><rect x="40" y="110" width="326" height="8" fill="#ddd"/><rect x="40" y="134" width="326" height="8" fill="#ddd"/><rect x="40" y="158" width="240" height="8" fill="#ddd"/></svg>',
)}`;

interface Kept {
  readonly id: string;
  readonly fileName: string;
  readonly size: number;
  readonly uploadedAt: number;
  readonly read: Pick<PendingExpense, 'supplierName' | 'number' | 'issueDate' | 'grossCents' | 'errorCount' | 'warningCount'>;
}

const NOTHING_READ: Kept['read'] = { supplierName: null, number: null, issueDate: null, grossCents: null, errorCount: 5, warningCount: 1 };
const HOTEL: Kept = {
  id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c01',
  fileName: 'Хотел Рила 4512.pdf',
  size: 184_320,
  uploadedAt: Date.parse('2026-12-17T08:30:00Z'),
  read: { supplierName: 'Хотел Рила АД', number: '0000004512', issueDate: '2026-12-14', grossCents: 21600, errorCount: 0, warningCount: 1 },
};

const byCompany = new Map<string, Kept[]>();
function expensesOf(companyId: string): Kept[] {
  const kept = byCompany.get(companyId) ?? [HOTEL];
  byCompany.set(companyId, kept);
  return kept;
}

const scanned = (kept: Kept, now: number): boolean => now - kept.uploadedAt >= SCAN_MS;

function blockOf(kept: Kept, now: number): PendingExpense {
  const done = scanned(kept, now);
  const nothing = { supplierName: null, number: null, issueDate: null, grossCents: null, errorCount: 0, warningCount: 0 };
  return {
    id: kept.id,
    status: done ? 'awaiting_confirmation' : 'scanning',
    fileName: kept.fileName,
    uploadedAt: new Date(kept.uploadedAt).toISOString(),
    firstPage: done ? { url: PAGE_URL, expiresAt: new Date(now + VALID_FOR_MS).toISOString(), ...PAGE } : null,
    kind: 'invoice',
    currency: 'EUR',
    ...(done ? kept.read : nothing),
  };
}

// The file of the form; a body that is not a form (the check of the mocks sends none) is a file of its own.
async function fileOf(request: Request): Promise<{ name: string; size: number }> {
  if (request.headers.get('content-type')?.startsWith('multipart/form-data') !== true) return { name: 'document.pdf', size: 0 };
  const file = (await request.formData()).get('file');
  return file instanceof File ? { name: file.name, size: file.size } : { name: 'document.pdf', size: 0 };
}

export const expensesHandlers = [
  http.post('*/api/v1/companies/:companyId/expenses', async ({ params, request }) => {
    const kept = expensesOf(String(params['companyId']));
    const now = Date.now();
    const file = await fileOf(request);
    const known = kept.find((one) => one.fileName === file.name && one.size === file.size);
    if (known !== undefined) {
      const answer: UploadedExpense = { expenseId: known.id, status: scanned(known, now) ? 'awaiting_confirmation' : 'scanning', alreadyUploaded: true };
      return HttpResponse.json(answer);
    }
    const added: Kept = { id: crypto.randomUUID(), fileName: file.name, size: file.size, uploadedAt: now, read: NOTHING_READ };
    kept.push(added);
    const answer: UploadedExpense = { expenseId: added.id, status: 'scanning', alreadyUploaded: false };
    return HttpResponse.json(answer);
  }),
  http.get('*/api/v1/companies/:companyId/expenses/pending', ({ params }) => {
    const now = Date.now();
    const answer: PendingExpenses = { items: [...expensesOf(String(params['companyId']))].sort((a, b) => b.uploadedAt - a.uploadedAt).map((kept) => blockOf(kept, now)) };
    return HttpResponse.json(answer);
  }),
];
