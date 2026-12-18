import {
  type ConfirmedExpense,
  type ConfirmedExpenses,
  EXPENSE_NOT_FOUND_MESSAGE,
  EXPENSE_VERSION_CONFLICT_MESSAGE,
  type Expense,
  type PendingExpense,
  type PendingExpenses,
  type UploadedExpense,
  confirmExpenseSchema,
  dismissExpenseProblemSchema,
  expenseVersionSchema,
  moveExpenseSchema,
  rejectExpenseSchema,
  rescanExpenseSchema,
  updateExpenseSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import { errorAnswer, jsonBody } from './common';

// The mocks of the expenses: POST /companies/{companyId}/expenses, GET /companies/{companyId}/expenses/pending and the
// drawer of one: GET, PATCH and DELETE /companies/{companyId}/expenses/{expenseId}, POST .../dismissals, .../rescan,
// .../confirmation, .../rejection, .../reopening and .../move, and the table of the confirmed and the rejected ones,
// GET /companies/{companyId}/expenses. In memory, by company. An uploaded file is „Сканира се“ for 3 seconds, then
// „Чака потвърждение“ with the image of its first page and nothing read, as the api without a key for the AI leaves
// it; a file of the same name and size is already there. One expense waits from the start, read in full. No expense
// of the mock names another company as its recipient, so none is offered a move.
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

// When „Сканирай наново“ was pressed, by expense: it is „Сканира се“ for 3 seconds again.
const rescans = new Map<string, number>();
const scanned = (kept: Kept, now: number): boolean => now - Math.max(kept.uploadedAt, rescans.get(kept.id) ?? 0) >= SCAN_MS;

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

// The two treatments the mock of the drawer knows: the made-up ids of 20% and 9% of the mock of the treatments.
const T20 = '0193d0a1-0101-7a00-8000-000000000101';
const T9 = '0193d0a1-0102-7a00-8000-000000000102';

// The forms as the drawer left them, by expense. The mock keeps what is typed and flags only two things, as the api
// would: a missing number (an error) and a number that is not ten digits (a warning „Вярно е“ takes off).
const forms = new Map<string, Expense>();

function flaggedOf(expense: Expense, dismissed: readonly string[]): Expense['problems'] {
  const number = expense.number?.trim() ?? '';
  if (number === '') return [{ id: 'required:number', field: 'number', severity: 'error', text: 'Липсва номерът на документа', fields: ['number'] }];
  if (/^\d{10}$/.test(number) || dismissed.includes('number-digits:number')) return [];
  return [{ id: 'number-digits:number', field: 'number', severity: 'warning', text: `Номерът на фактура от български доставчик е десет цифри, а този е „${number}“. Провери го по снимката.`, fields: ['number'] }];
}

// The expense `id` as its drawer reads it: the one kept, else the hotel with two rates (180,00 + 16,20 at 9% and
// 35,00 + 7,00 at 20% are 238,20). Any id answers, so the check of the mocks reads one too.
function formOf(companyId: string, id: string, now: number): Expense {
  const known = forms.get(id);
  if (known !== undefined) {
    // A scan that was asked for again is over after its 3 seconds: the form is as it was (the mock reads nothing new).
    if (known.status !== 'scanning' || now - (rescans.get(id) ?? 0) < SCAN_MS) return known;
    const back: Expense = { ...known, status: 'awaiting_confirmation', version: known.version + 1 };
    forms.set(id, back);
    return back;
  }
  const kept = expensesOf(companyId).find((one) => one.id === id);
  const read = kept === undefined || kept === HOTEL;
  const expense: Expense = {
    id,
    version: 1,
    status: kept !== undefined && !scanned(kept, now) ? 'scanning' : 'awaiting_confirmation',
    fileName: kept?.fileName ?? HOTEL.fileName,
    uploadedAt: new Date(kept?.uploadedAt ?? HOTEL.uploadedAt).toISOString(),
    supplierName: read ? 'Хотел Рила АД' : null,
    supplierEik: read ? '175074752' : null,
    supplierVatNumber: read ? 'BG175074752' : null,
    supplierCountry: read ? 'BG' : null,
    supplierIban: null,
    supplierStreet: null,
    supplierStreetNumber: null,
    supplierCity: null,
    supplierPostalCode: null,
    supplierRegion: null,
    recipientName: null,
    recipientEik: null,
    recipientVatNumber: null,
    kind: 'invoice',
    number: read ? '0000004512' : null,
    issueDate: read ? '2026-12-14' : null,
    taxEventDate: read ? '2026-12-14' : null,
    receivedDate: '2026-12-17',
    dueDate: null,
    description: read ? 'Хотел' : null,
    correctedNumber: null,
    correctedIssueDate: null,
    currency: 'EUR',
    lines: read ? [{ vatTreatmentId: T9, netCents: 18000, vatCents: 1620 }, { vatTreatmentId: T20, netCents: 3500, vatCents: 700 }] : [],
    grossCents: read ? 23820 : null,
    everConfirmed: false,
    rejection: null,
    suggestedRejectReason: null,
    moveTo: null,
    eikFromVatNumber: [],
    pages: [{ pageNumber: 1, image: { url: PAGE_URL, expiresAt: new Date(now + VALID_FOR_MS).toISOString(), ...PAGE } }],
    // The picture of the mock is a made-up one: no field has a place on it.
    places: [],
    problems: [],
    supplierCheck: read ? { tone: 'ok', text: 'Намерен във VIES: ХОТЕЛ РИЛА АД. Ще се добави като контрагент при потвърждението.', counterpartyId: null } : null,
    euro: null,
  };
  return { ...expense, problems: expense.status === 'scanning' ? [] : flaggedOf(expense, []) };
}

const dismissedOf = new Map<string, string[]>();

// The table „Потвърдени“ from the start: Cloudbase in dollars (240,00 USD at 1,0842 are 221,36 €) and a credit note of
// 50,00 € in December, a debit note in November, and a receipt rejected in December, which is in no sum. What the
// drawer confirms or rejects comes on top.
type Row = ConfirmedExpense & { readonly grossEurCents: number };
const row = (id: string, kind: Row['kind'], number: string, issueDate: string, supplierName: string, currency: string, grossCents: number, grossEurCents: number): Row => ({
  id: `0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c${id}`,
  kind,
  status: 'confirmed',
  month: issueDate.slice(0, 7),
  number,
  issueDate,
  supplierName,
  fileName: `${supplierName} ${number}.pdf`,
  currency,
  grossCents,
  grossEurCents,
  rejection: null,
});
const CONFIRMED: readonly Row[] = [
  row('11', 'invoice', 'INV-2026-1187', '2026-12-05', 'Cloudbase Inc.', 'USD', 24000, 22136),
  { ...row('14', 'invoice', '', '2026-12-03', '', 'EUR', 0, 0), status: 'rejected', number: null, issueDate: null, grossCents: null, fileName: 'Касова бележка.jpg', rejection: { reason: 'not_invoice', text: null } },
  row('12', 'credit_note', '0000771204', '2026-12-02', 'Вивател ЕАД', 'EUR', -5000, -5000),
  row('13', 'debit_note', '0000031877', '2026-11-28', 'Петрол Трейд ООД', 'EUR', 1200, 1200),
];
// The rows the drawer made, by company; the newest on top.
const madeOf = new Map<string, Row[]>();
function unlist(companyId: string, id: string): void {
  madeOf.set(companyId, (madeOf.get(companyId) ?? []).filter((one) => one.id !== id));
}
function list(companyId: string, expense: Expense): void {
  unlist(companyId, expense.id);
  const gross = expense.grossCents;
  const signed = gross === null ? null : expense.kind === 'credit_note' ? -Math.abs(gross) : gross;
  const made: Row = {
    id: expense.id,
    kind: expense.kind,
    status: expense.status === 'rejected' ? 'rejected' : 'confirmed',
    month: (expense.issueDate ?? expense.receivedDate ?? '2026-12-17').slice(0, 7),
    number: expense.number,
    issueDate: expense.issueDate,
    supplierName: expense.supplierName ?? '',
    fileName: expense.fileName,
    currency: expense.currency,
    grossCents: signed,
    grossEurCents: signed ?? 0,
    rejection: expense.rejection,
  };
  madeOf.set(companyId, [made, ...(madeOf.get(companyId) ?? [])]);
}

// The expenses deleted or moved away: the mock no longer has them.
const goneIds = new Set<string>();
const notFound = () => errorAnswer(404, 'NOT_FOUND', EXPENSE_NOT_FOUND_MESSAGE);

function versionConflict(current: Expense) {
  return errorAnswer(409, 'VERSION_CONFLICT', EXPENSE_VERSION_CONFLICT_MESSAGE, { current });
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
  http.get('*/api/v1/companies/:companyId/expenses', ({ params }) => {
    // By months, the newest first; a sort keeps the order inside a month. A rejected row is in no sum.
    const rows = [...(madeOf.get(String(params['companyId'])) ?? []), ...CONFIRMED].sort((a, b) => b.month.localeCompare(a.month));
    const months = [...new Set(rows.map((one) => one.month))];
    const answer: ConfirmedExpenses = {
      items: rows.map((one) => ({ ...one, grossEurCents: one.status === 'confirmed' ? one.grossEurCents : null })),
      nextCursor: null,
      months: months.map((month) => ({ month, confirmedEurCents: rows.filter((one) => one.month === month && one.status === 'confirmed').reduce((sum, one) => sum + one.grossEurCents, 0) })),
    };
    return HttpResponse.json(answer);
  }),
  http.get('*/api/v1/companies/:companyId/expenses/pending', ({ params }) => {
    const now = Date.now();
    const answer: PendingExpenses = { items: [...expensesOf(String(params['companyId']))].filter((kept) => !goneIds.has(kept.id) && !['confirmed', 'rejected'].includes(forms.get(kept.id)?.status ?? '')).sort((a, b) => b.uploadedAt - a.uploadedAt).map((kept) => blockOf(kept, now)) };
    return HttpResponse.json(answer);
  }),
  http.get('*/api/v1/companies/:companyId/expenses/:expenseId', ({ params }) =>
    goneIds.has(String(params['expenseId'])) ? notFound() : HttpResponse.json(formOf(String(params['companyId']), String(params['expenseId']), Date.now())),
  ),
  http.patch('*/api/v1/companies/:companyId/expenses/:expenseId', async ({ params, request }) => {
    const id = String(params['expenseId']);
    const current = formOf(String(params['companyId']), id, Date.now());
    const body = updateExpenseSchema.safeParse(await jsonBody(request));
    // A body that is not a form (the check of the mocks sends an empty one) changes nothing.
    if (!body.success) return HttpResponse.json(current);
    const { version, ...typed } = body.data;
    if (version !== current.version) return versionConflict(current);
    // The number is typed anew: „Вярно е“ on the one before no longer holds.
    if (typed.number !== current.number) dismissedOf.delete(id);
    const next: Expense = { ...current, ...typed, version: version + 1 };
    const saved = { ...next, problems: flaggedOf(next, dismissedOf.get(id) ?? []) };
    forms.set(id, saved);
    return HttpResponse.json(saved);
  }),
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/dismissals', async ({ params, request }) => {
    const id = String(params['expenseId']);
    const current = formOf(String(params['companyId']), id, Date.now());
    const body = dismissExpenseProblemSchema.safeParse(await jsonBody(request));
    if (!body.success) return HttpResponse.json(current);
    if (body.data.version !== current.version) return versionConflict(current);
    if (!current.problems.some((problem) => problem.id === body.data.problemId && problem.severity === 'warning')) return errorAnswer(404, 'NOT_FOUND', EXPENSE_NOT_FOUND_MESSAGE);
    dismissedOf.set(id, [...(dismissedOf.get(id) ?? []), body.data.problemId]);
    const next: Expense = { ...current, version: current.version + 1 };
    const saved = { ...next, problems: flaggedOf(next, dismissedOf.get(id) ?? []) };
    forms.set(id, saved);
    return HttpResponse.json(saved);
  }),
  // „Сканирай наново“: an expense that awaits a confirmation or is confirmed; it is „Сканира се“ for 3 seconds and
  // comes back as it was, waiting (the mock reads nothing new, so a confirmed one comes back with no difference).
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/rescan', async ({ params, request }) => {
    const id = String(params['expenseId']);
    const now = Date.now();
    const current = formOf(String(params['companyId']), id, now);
    const body = rescanExpenseSchema.safeParse(await jsonBody(request));
    if (!body.success) return HttpResponse.json(current);
    if (body.data.version !== current.version) return versionConflict(current);
    if (current.status !== 'awaiting_confirmation' && current.status !== 'confirmed') return errorAnswer(409, 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'Наново се сканира само разход, който чака потвърждение или е потвърден.');
    unlist(String(params['companyId']), id);
    rescans.set(id, now);
    const saved: Expense = { ...current, status: 'scanning', version: current.version + 1, problems: [] };
    forms.set(id, saved);
    return HttpResponse.json(saved);
  }),
  // „Потвърди“: refused while an error is flagged; else the expense is confirmed and is a row of the table. The mock
  // keeps expenses in euro only.
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/confirmation', async ({ params, request }) => {
    const companyId = String(params['companyId']);
    const id = String(params['expenseId']);
    const current = formOf(companyId, id, Date.now());
    const body = confirmExpenseSchema.safeParse(await jsonBody(request));
    if (!body.success) return HttpResponse.json(current);
    if (body.data.version !== current.version) return versionConflict(current);
    if (current.status !== 'awaiting_confirmation') return errorAnswer(409, 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'Разходът не чака потвърждение и не се променя.');
    const [error] = current.problems.filter((problem) => problem.severity === 'error');
    if (error !== undefined) return errorAnswer(409, 'EXPENSE_HAS_ERRORS', `Разходът не се потвърждава, докато има грешка: ${error.text}`);
    const saved: Expense = { ...current, status: 'confirmed', everConfirmed: true, version: current.version + 1 };
    forms.set(id, saved);
    list(companyId, saved);
    return HttpResponse.json(saved);
  }),
  // „Отхвърли“, with the reason: the expense is a row of the table with it.
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/rejection', async ({ params, request }) => {
    const companyId = String(params['companyId']);
    const id = String(params['expenseId']);
    const current = formOf(companyId, id, Date.now());
    const body = rejectExpenseSchema.safeParse(await jsonBody(request));
    if (!body.success) return HttpResponse.json(current);
    if (body.data.version !== current.version) return versionConflict(current);
    if (current.status !== 'awaiting_confirmation') return errorAnswer(409, 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'Отхвърля се само разход, който чака потвърждение.');
    const text = body.data.reason === 'other' ? (body.data.text?.trim() ?? '') : null;
    if (text === '') return errorAnswer(400, 'VALIDATION_FAILED', 'Напиши защо отхвърляш разхода.');
    const saved: Expense = { ...current, status: 'rejected', rejection: { reason: body.data.reason, text }, problems: [], version: current.version + 1 };
    forms.set(id, saved);
    list(companyId, saved);
    return HttpResponse.json(saved);
  }),
  // „Върни за проверка“ and „Поправи“: the expense awaits a confirmation again with the same values.
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/reopening', async ({ params, request }) => {
    const companyId = String(params['companyId']);
    const id = String(params['expenseId']);
    const current = formOf(companyId, id, Date.now());
    const body = expenseVersionSchema.safeParse(await jsonBody(request));
    if (!body.success) return HttpResponse.json(current);
    if (body.data.version !== current.version) return versionConflict(current);
    if (current.status !== 'rejected' && current.status !== 'confirmed') return errorAnswer(409, 'EXPENSE_NOT_REOPENED', 'За проверка се връща само отхвърлен или потвърден разход.');
    const next: Expense = { ...current, status: 'awaiting_confirmation', rejection: null, version: current.version + 1 };
    const saved = { ...next, problems: flaggedOf(next, dismissedOf.get(id) ?? []) };
    forms.set(id, saved);
    unlist(companyId, id);
    return HttpResponse.json(saved);
  }),
  // „Изтрий“: only an expense that was never confirmed, and not while it is being scanned.
  http.delete('*/api/v1/companies/:companyId/expenses/:expenseId', ({ params }) => {
    const companyId = String(params['companyId']);
    const id = String(params['expenseId']);
    if (goneIds.has(id)) return notFound();
    const current = formOf(companyId, id, Date.now());
    if (current.everConfirmed) return errorAnswer(409, 'EXPENSE_WAS_CONFIRMED', 'Разход, който е бил потвърден, не се изтрива. Поправи го или го отхвърли.');
    if (current.status === 'scanning') return errorAnswer(409, 'EXPENSE_NOT_AWAITING_CONFIRMATION', 'Разходът се сканира в момента. Изчакай сканирането, за да го изтриеш.');
    goneIds.add(id);
    unlist(companyId, id);
    return new HttpResponse(null, { status: 204 });
  }),
  // „Премести във …“: no expense of the mock names another company, so the move is refused as the api refuses it.
  http.post('*/api/v1/companies/:companyId/expenses/:expenseId/move', async ({ params, request }) => {
    const current = formOf(String(params['companyId']), String(params['expenseId']), Date.now());
    const body = moveExpenseSchema.safeParse(await jsonBody(request));
    if (body.success && body.data.version !== current.version) return versionConflict(current);
    return errorAnswer(409, 'EXPENSE_NOT_MOVED', 'Разходът се мести само във фирмата, която документът сочи за получател, и само ако имаш достъп до нея.');
  }),
];
