import {
  type ConfirmDocument,
  confirmDocumentSchema,
  DOCUMENT_HAS_BLOCKING_FINDING_MESSAGE,
  DOCUMENT_NOT_FOUND_MESSAGE,
  DOCUMENT_VERSION_CONFLICT_MESSAGE,
  DOCUMENT_VOID_MESSAGE,
  type Document as DocumentDto,
  type DocumentLine,
  documentParamsSchema,
  type DocumentPatch,
  documentPatchSchema,
  EXTRACTION_IN_PROGRESS_MESSAGE,
  type FieldSource,
  type FieldSources,
  nextDocumentQuerySchema,
  PERIOD_LOCKED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
  voidDocumentSchema,
} from '@invoicely/shared';
import { http, HttpResponse } from 'msw';
import type { z } from 'zod';
import { categoryMockIds } from './categories';

// The mocks of the document of the work screen (INV-116): GET, PATCH, confirm, next and void under
// /companies/{companyId}/documents/{documentId}. One document for each case of the screen, the same for every company
// (the buyer is „Примерна Фирма ЕООД“, ЕИК 999000113); the suppliers are made up, with ЕИК of the series 999…. The
// documents are kept in memory: PATCH, confirm and void change what the next GET answers. An unknown id answers 404.

export const documentMockIds = {
  processing: '0193e2d0-0001-7a00-8b00-000000000001',
  reviewDone: '0193e2d0-0001-7a00-8b00-000000000002',
  reviewFailed: '0193e2d0-0001-7a00-8b00-000000000003',
  reviewSkippedLimit: '0193e2d0-0001-7a00-8b00-000000000004',
  reviewOff: '0193e2d0-0001-7a00-8b00-000000000005',
  ready: '0193e2d0-0001-7a00-8b00-000000000006',
  noFile: '0193e2d0-0001-7a00-8b00-000000000007',
  blockingFinding: '0193e2d0-0001-7a00-8b00-000000000008',
  lockedPeriod: '0193e2d0-0001-7a00-8b00-000000000009',
  posted: '0193e2d0-0001-7a00-8b00-000000000010',
  exported: '0193e2d0-0001-7a00-8b00-000000000011',
  voided: '0193e2d0-0001-7a00-8b00-000000000012',
  versionConflict: '0193e2d0-0001-7a00-8b00-000000000013',
  // INV-135 К8: the next invoice of „Телеком Тест ЕАД“, its category filled from the company memory.
  telekomCopy: '0193e2d0-0001-7a00-8b00-000000000014',
} as const;

const MARIA = { id: '0193e2d0-0002-7a00-8b00-000000000001', name: 'Мария Тестова' };
// The colleague who changed the document of the conflict (К8).
const GEORGI = { id: '0193e2d0-0002-7a00-8b00-000000000002', name: 'Георги Тестов' };
const CONFLICT_AT = '2026-11-30T12:05:00Z';
const NOW = '2026-11-30T10:00:00Z';

const EXTRACTION_ID = '0193e2d0-0003-7a00-8b00-000000000001';
const jobId = (n: number) => `0193e2d0-0004-7a00-8b00-${String(n).padStart(12, '0')}`;
const fileId = (n: number) => `0193e2d0-0005-7a00-8b00-${String(n).padStart(12, '0')}`;
const lineId = (n: number) => `0193e2d0-0006-7a00-8b00-${String(n).padStart(12, '0')}`;

const ai = (verifiedBy: FieldSource['verifiedBy'] = []): FieldSource => ({ source: 'ai', extractionId: EXTRACTION_ID, verifiedBy });
const human: FieldSource = { source: 'human', verifiedBy: [] };

const SUPPLIERS = {
  telekom: { name: 'Телеком Тест ЕАД', eik: '999000214', vatNumber: 'BG999000214', address: 'гр. София, ул. Примерна 1' },
  fuel: { name: 'Горива Тест ЕООД', eik: '999000227', vatNumber: 'BG999000227', address: 'гр. Пловдив, бул. Тестов 12' },
  software: { name: 'Софтуер Тест ООД', eik: '999000234', vatNumber: 'BG999000234', address: 'гр. Варна, ул. Морска 5' },
  office: { name: 'Офис Консумативи Тест ЕООД', eik: '999000241', vatNumber: 'BG999000241', address: 'гр. Русе, ул. Дунав 8' },
} as const;

function counterparty(supplier: (typeof SUPPLIERS)[keyof typeof SUPPLIERS]): DocumentDto['counterparty'] {
  return { id: null, match: null, country: 'BG', ...supplier };
}

const NO_COUNTERPARTY: DocumentDto['counterparty'] = {
  id: null,
  match: null,
  name: null,
  eik: null,
  vatNumber: null,
  country: null,
  address: null,
};

function line(n: number, fields: Omit<DocumentLine, 'id' | 'lineNo'>): DocumentLine {
  return { id: lineId(n), lineNo: 1, ...fields };
}

// „Телеком Тест ЕАД“, № 0000004512 от 24.11.2026: 5000 + 1000 = 6000 cents, one line, every field from AI.
const TELEKOM_SOURCES: FieldSources = {
  direction: ai(['buyer_is_company']),
  kind: ai(),
  number: ai(),
  issueDate: ai(),
  taxEventDate: ai(),
  dueDate: ai(),
  'counterparty.name': ai(),
  'counterparty.eik': ai(['eik_checksum']),
  'counterparty.vatNumber': ai(),
  netCents: ai(['sums_match']),
  vatCents: ai(['sums_match']),
  grossCents: ai(['sums_match']),
};

const TELEKOM_LINE = line(1, {
  description: 'Интернет, ноември 2026',
  quantity: '1.0000',
  unitCode: 'MON',
  unitPrice: '50.0000',
  netCents: 5000,
  vatCents: 1000,
  rateBp: 2000,
  categoryId: categoryMockIds.internet,
  fieldSources: { description: ai(), netCents: ai(['sums_match']), vatCents: ai(['sums_match']) },
});

const TELEKOM: DocumentDto = {
  id: documentMockIds.reviewDone,
  version: 3,
  status: 'review',
  direction: 'incoming',
  kind: 'invoice',
  number: '0000004512',
  issueDate: '2026-11-24',
  taxEventDate: '2026-11-24',
  dueDate: '2026-12-08',
  accountingPeriod: '2026-11',
  vatPeriod: '2026-11',
  accountingPeriodNote: null,
  counterparty: counterparty(SUPPLIERS.telekom),
  currency: 'EUR',
  fxRate: '1.000000',
  netCents: 5000,
  vatCents: 1000,
  grossCents: 6000,
  netEurCents: 5000,
  vatEurCents: 1000,
  grossEurCents: 6000,
  totalsSource: 'printed',
  vatExemptionReason: null,
  lines: [TELEKOM_LINE],
  fieldSources: TELEKOM_SOURCES,
  file: { id: fileId(1), originalName: 'faktura-telekom.pdf', mime: 'application/pdf', sizeBytes: 48213 },
  extraction: { state: 'done', jobId: jobId(1) },
  findingCounts: { blocking: 0, critical: 0, warning: 0 },
  period: { accountingLocked: false, vatLocked: false },
  allowedActions: ['edit', 'confirm', 'void'],
  voidReason: null,
  createdAt: '2026-11-24T09:15:00Z',
  createdBy: MARIA,
  updatedAt: '2026-11-24T09:20:00Z',
};

// A document whose fields nobody has filled yet.
const EMPTY_FIELDS = {
  direction: null,
  kind: null,
  number: null,
  issueDate: null,
  taxEventDate: null,
  dueDate: null,
  accountingPeriod: null,
  vatPeriod: null,
  counterparty: NO_COUNTERPARTY,
  fxRate: null,
  netCents: null,
  vatCents: null,
  grossCents: null,
  netEurCents: null,
  vatEurCents: null,
  grossEurCents: null,
  lines: [],
  fieldSources: {},
} as const satisfies Partial<DocumentDto>;

// „Горива Тест ЕООД“: diesel and parking, two lines, the number typed by a human.
const FUEL_LINES: DocumentLine[] = [
  line(2, {
    description: 'Дизел',
    quantity: '40.0000',
    unitCode: 'LTR',
    unitPrice: '1.6000',
    netCents: 6400,
    vatCents: 1280,
    rateBp: 2000,
    categoryId: categoryMockIds.fuel,
    fieldSources: { description: ai(), netCents: ai(['sums_match']) },
  }),
  {
    ...line(3, {
      description: 'Паркинг',
      quantity: '1.0000',
      unitCode: 'H87',
      unitPrice: '5.0000',
      netCents: 500,
      vatCents: 100,
      rateBp: 2000,
      categoryId: categoryMockIds.fuel,
      fieldSources: { description: ai(), netCents: ai(['sums_match']) },
    }),
    lineNo: 2,
  },
];

const SOFTWARE_LINE = line(4, {
  description: 'Абонамент за счетоводен софтуер, декември 2026',
  quantity: '1.0000',
  unitCode: 'MON',
  unitPrice: '30.0000',
  netCents: 3000,
  vatCents: 600,
  rateBp: 2000,
  categoryId: categoryMockIds.software,
  fieldSources: {},
});

const HUMAN_SOURCES: FieldSources = { number: human, issueDate: human, 'counterparty.name': human, netCents: human };

const SEED: readonly DocumentDto[] = [
  {
    ...TELEKOM,
    ...EMPTY_FIELDS,
    id: documentMockIds.processing,
    version: 1,
    status: 'uploaded',
    file: { id: fileId(2), originalName: 'snimka-kasov-bon.jpg', mime: 'image/jpeg', sizeBytes: 812455 },
    extraction: { state: 'running', jobId: jobId(2) },
    allowedActions: [],
    createdAt: '2026-11-30T09:58:00Z',
    updatedAt: '2026-11-30T09:58:00Z',
  },
  TELEKOM,
  {
    ...TELEKOM,
    ...EMPTY_FIELDS,
    id: documentMockIds.reviewFailed,
    version: 2,
    file: { id: fileId(3), originalName: 'skaniran-dokument.pdf', mime: 'application/pdf', sizeBytes: 2304117 },
    extraction: { state: 'failed', jobId: jobId(3) },
    allowedActions: ['edit', 'confirm', 'void', 'extract'],
  },
  {
    ...TELEKOM,
    ...EMPTY_FIELDS,
    id: documentMockIds.reviewSkippedLimit,
    version: 1,
    file: { id: fileId(4), originalName: 'faktura-noemvri.pdf', mime: 'application/pdf', sizeBytes: 98112 },
    extraction: { state: 'skipped_limit', jobId: null },
    allowedActions: ['edit', 'confirm', 'void', 'extract'],
  },
  {
    ...TELEKOM,
    id: documentMockIds.reviewOff,
    version: 2,
    number: '2026001187',
    issueDate: '2026-11-27',
    taxEventDate: '2026-11-27',
    dueDate: '2026-12-11',
    counterparty: counterparty(SUPPLIERS.software),
    netCents: 3000,
    vatCents: 600,
    grossCents: 3600,
    netEurCents: 3000,
    vatEurCents: 600,
    grossEurCents: 3600,
    lines: [SOFTWARE_LINE],
    fieldSources: HUMAN_SOURCES,
    file: { id: fileId(5), originalName: 'faktura-softuer.pdf', mime: 'application/pdf', sizeBytes: 61540 },
    extraction: { state: 'off', jobId: null },
  },
  {
    ...TELEKOM,
    id: documentMockIds.ready,
    version: 4,
    status: 'ready',
    number: '0000012345',
    issueDate: '2026-11-18',
    taxEventDate: '2026-11-18',
    dueDate: null,
    counterparty: counterparty(SUPPLIERS.fuel),
    netCents: 6900,
    vatCents: 1380,
    grossCents: 8280,
    netEurCents: 6900,
    vatEurCents: 1380,
    grossEurCents: 8280,
    lines: FUEL_LINES,
    fieldSources: { ...TELEKOM_SOURCES, number: human },
    file: { id: fileId(6), originalName: 'faktura-gorivo.pdf', mime: 'application/pdf', sizeBytes: 55020 },
    extraction: { state: 'done', jobId: jobId(6) },
    allowedActions: ['edit', 'void'],
  },
  {
    ...TELEKOM,
    id: documentMockIds.noFile,
    version: 1,
    number: '0000000731',
    issueDate: '2026-11-20',
    taxEventDate: '2026-11-20',
    dueDate: null,
    counterparty: counterparty(SUPPLIERS.office),
    netCents: 2500,
    vatCents: 500,
    grossCents: 3000,
    netEurCents: 2500,
    vatEurCents: 500,
    grossEurCents: 3000,
    lines: [
      line(5, {
        description: 'Хартия А4, 5 пакета',
        quantity: '5.0000',
        unitCode: 'H87',
        unitPrice: '5.0000',
        netCents: 2500,
        vatCents: 500,
        rateBp: 2000,
        categoryId: categoryMockIds.materials,
        fieldSources: {},
      }),
    ],
    fieldSources: HUMAN_SOURCES,
    file: null,
    extraction: { state: 'none', jobId: null },
  },
  // A second invoice of the same supplier with the same number: the blocking finding of a duplicate (ADR-003 §18).
  {
    ...TELEKOM,
    id: documentMockIds.blockingFinding,
    version: 1,
    file: { id: fileId(7), originalName: 'faktura-telekom-kopie.pdf', mime: 'application/pdf', sizeBytes: 48213 },
    extraction: { state: 'done', jobId: jobId(7) },
    findingCounts: { blocking: 1, critical: 0, warning: 0 },
    allowedActions: ['edit', 'void'],
  },
  {
    ...TELEKOM,
    id: documentMockIds.lockedPeriod,
    version: 5,
    status: 'ready',
    number: '0000004377',
    issueDate: '2026-10-24',
    taxEventDate: '2026-10-24',
    dueDate: '2026-11-07',
    accountingPeriod: '2026-10',
    vatPeriod: '2026-10',
    lines: [{ ...TELEKOM_LINE, id: lineId(6), description: 'Интернет, октомври 2026' }],
    file: { id: fileId(8), originalName: 'faktura-telekom-oktomvri.pdf', mime: 'application/pdf', sizeBytes: 47980 },
    extraction: { state: 'done', jobId: jobId(8) },
    period: { accountingLocked: true, vatLocked: true },
    allowedActions: [],
  },
  {
    ...TELEKOM,
    id: documentMockIds.posted,
    version: 6,
    status: 'posted',
    number: '0000004401',
    issueDate: '2026-11-03',
    taxEventDate: '2026-11-03',
    file: { id: fileId(9), originalName: 'faktura-telekom-2.pdf', mime: 'application/pdf', sizeBytes: 47120 },
    extraction: { state: 'done', jobId: jobId(9) },
    allowedActions: ['edit', 'void'],
  },
  {
    ...TELEKOM,
    id: documentMockIds.exported,
    version: 7,
    status: 'exported',
    number: '0000004288',
    issueDate: '2026-11-02',
    taxEventDate: '2026-11-02',
    file: { id: fileId(10), originalName: 'faktura-telekom-3.pdf', mime: 'application/pdf', sizeBytes: 46871 },
    extraction: { state: 'done', jobId: jobId(10) },
    allowedActions: ['edit'],
  },
  {
    ...TELEKOM,
    id: documentMockIds.voided,
    version: 4,
    status: 'void',
    file: { id: fileId(11), originalName: 'faktura-telekom-greshka.pdf', mime: 'application/pdf', sizeBytes: 48213 },
    extraction: { state: 'done', jobId: jobId(11) },
    allowedActions: [],
    voidReason: 'Качен по грешка',
  },
  // A colleague changed it after it was opened: every PATCH answers 409 (К8).
  {
    ...TELEKOM,
    id: documentMockIds.versionConflict,
    version: 8,
    number: '2026001190',
    counterparty: counterparty(SUPPLIERS.software),
    netCents: 3000,
    vatCents: 600,
    grossCents: 3600,
    netEurCents: 3000,
    vatEurCents: 600,
    grossEurCents: 3600,
    lines: [{ ...SOFTWARE_LINE, id: lineId(7) }],
    file: { id: fileId(12), originalName: 'faktura-softuer-2.pdf', mime: 'application/pdf', sizeBytes: 60212 },
    extraction: { state: 'done', jobId: jobId(12) },
    updatedAt: CONFLICT_AT,
  },
  // INV-135 К8, „копие от Телеком“: the December invoice of „Телеком Тест ЕАД“. The category of its line comes from the
  // company memory, remembered when the first Телеком document (reviewDone) was confirmed.
  {
    ...TELEKOM,
    id: documentMockIds.telekomCopy,
    version: 2,
    number: '0000004630',
    issueDate: '2026-12-01',
    taxEventDate: '2026-12-01',
    dueDate: '2026-12-15',
    accountingPeriod: '2026-12',
    vatPeriod: '2026-12',
    lines: [
      {
        ...TELEKOM_LINE,
        id: lineId(8),
        description: 'Интернет, декември 2026',
        fieldSources: {
          ...TELEKOM_LINE.fieldSources,
          categoryId: {
            source: 'memory',
            origin: { kind: 'previous_document', documentId: documentMockIds.reviewDone },
            verifiedBy: [],
          },
        },
      },
    ],
    file: { id: fileId(13), originalName: 'faktura-telekom-dekemvri.pdf', mime: 'application/pdf', sizeBytes: 48390 },
    extraction: { state: 'done', jobId: jobId(13) },
    createdAt: '2026-12-01T09:30:00Z',
    updatedAt: '2026-12-01T09:31:00Z',
  },
];

// The documents in the order of the list; the queue (/next) follows it.
const documents = new Map<string, DocumentDto>(SEED.map((d) => [d.id, d]));

// ---------------------------------------------------------------------------------------------------------------
// The answers.

function error(status: number, code: string, message: string, details?: Record<string, unknown>) {
  return HttpResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status });
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>((v, key) => (v !== null && typeof v === 'object' ? Reflect.get(v, key) : undefined), input);
}

// 400 VALIDATION_FAILED with a field error for every issue (ADR-001 §11): the code of the contract when the schema
// gives one (`params.code`), REQUIRED for a missing field.
function validationFailed(issues: readonly z.core.$ZodIssue[], input: unknown) {
  const fields = issues.map((i) => {
    const path = i.path.map(String).join('.');
    const params: unknown = 'params' in i ? i.params : undefined;
    const code = params !== null && typeof params === 'object' && 'code' in params ? String(params.code) : null;
    if (code !== null) return { path, code, message: i.message };
    if (i.code === 'invalid_type' && valueAt(input, i.path) === undefined) {
      return { path, code: 'REQUIRED', message: 'Задължително поле' };
    }
    return { path, code: i.code.toUpperCase(), message: i.message };
  });
  return error(400, 'VALIDATION_FAILED', VALIDATION_FAILED_MESSAGE, { fields });
}

const notFound = () => error(404, 'DOCUMENT_NOT_FOUND', DOCUMENT_NOT_FOUND_MESSAGE);

function conflict(current: DocumentDto, changedBy = GEORGI, changedAt = current.updatedAt) {
  return error(409, 'VERSION_CONFLICT', DOCUMENT_VERSION_CONFLICT_MESSAGE, { current, changedBy, changedAt });
}

function periodLocked(doc: DocumentDto) {
  const kind = doc.period.accountingLocked ? 'accounting' : 'vat';
  const period = (kind === 'accounting' ? doc.accountingPeriod : doc.vatPeriod) ?? '2026-10';
  return error(422, 'PERIOD_LOCKED', PERIOD_LOCKED_MESSAGE, { kind, period });
}

const isLocked = (doc: DocumentDto) => doc.period.accountingLocked || doc.period.vatLocked;

// The checks every change shares: the document exists, is not void, its month is open and the version is current.
function refusal(doc: DocumentDto | undefined, version: number) {
  if (doc === undefined) return notFound();
  if (doc.status === 'void') return error(422, 'DOCUMENT_VOID', DOCUMENT_VOID_MESSAGE);
  if (isLocked(doc)) return periodLocked(doc);
  if (doc.id === documentMockIds.versionConflict) return conflict(doc, GEORGI, CONFLICT_AT);
  if (version !== doc.version) return conflict(doc, MARIA);
  return null;
}

function save(doc: DocumentDto): DocumentDto {
  documents.set(doc.id, doc);
  return doc;
}

// The value sent in the PATCH, else the old one.
const or = <T,>(sent: T | undefined, old: T): T => (sent === undefined ? old : sent);

// The fields of the PATCH become the human's (ADR-003 §6); the euro amounts follow an amount in euro.
function patched(doc: DocumentDto, patch: DocumentPatch): DocumentDto {
  const { counterparty: cp, lines } = patch;
  const sources: FieldSources = { ...doc.fieldSources };
  for (const name of Object.keys(patch)) if (name !== 'version' && name !== 'counterparty') sources[name] = human;
  for (const name of Object.keys(cp ?? {})) sources[`counterparty.${name}`] = human;
  const next: DocumentDto = {
    ...doc,
    direction: or(patch.direction, doc.direction),
    kind: or(patch.kind, doc.kind),
    number: or(patch.number, doc.number),
    issueDate: or(patch.issueDate, doc.issueDate),
    taxEventDate: or(patch.taxEventDate, doc.taxEventDate),
    dueDate: or(patch.dueDate, doc.dueDate),
    currency: or(patch.currency, doc.currency),
    fxRate: or(patch.fxRate, doc.fxRate),
    netCents: or(patch.netCents, doc.netCents),
    vatCents: or(patch.vatCents, doc.vatCents),
    grossCents: or(patch.grossCents, doc.grossCents),
    vatExemptionReason: or(patch.vatExemptionReason, doc.vatExemptionReason),
    counterparty: {
      ...doc.counterparty,
      name: or(cp?.name, doc.counterparty.name),
      eik: or(cp?.eik, doc.counterparty.eik),
      vatNumber: or(cp?.vatNumber, doc.counterparty.vatNumber),
      country: or(cp?.country, doc.counterparty.country),
      address: or(cp?.address, doc.counterparty.address),
    },
    lines:
      lines?.map((l, i) => ({
        ...l,
        id: l.id ?? lineId(1000 + i),
        fieldSources: doc.lines.find((old) => old.id === l.id)?.fieldSources ?? {},
      })) ?? doc.lines,
    fieldSources: sources,
    version: doc.version + 1,
    updatedAt: NOW,
  };
  if (next.currency !== 'EUR') return next;
  return { ...next, netEurCents: next.netCents, vatEurCents: next.vatCents, grossEurCents: next.grossCents };
}

// The Idempotency-Key of confirm and void (ADR-002 §8): the same key and body answer the first answer again; the same
// key with another body is 409 IDEMPOTENCY_KEY_REUSED.
const intents = new Map<string, { body: string; answer: DocumentDto }>();

function replay(key: string, body: unknown): Response | DocumentDto | null {
  const seen = intents.get(key);
  if (seen === undefined) return null;
  if (seen.body !== JSON.stringify(body)) {
    return error(409, 'IDEMPOTENCY_KEY_REUSED', 'Ключът за повторение вече е ползван за друга заявка');
  }
  return seen.answer;
}

async function readAction<S extends z.ZodType>(
  request: Request,
  params: Record<string, unknown>,
  schema: S,
  run: (doc: DocumentDto | undefined, body: z.infer<S>) => Response | DocumentDto,
) {
  const key = request.headers.get('Idempotency-Key');
  if (key === null || key === '') {
    return error(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Липсва заглавката Idempotency-Key');
  }
  const path = documentParamsSchema.safeParse(params);
  const raw: unknown = await request.json().catch(() => null);
  const body = schema.safeParse(raw);
  if (!path.success) return validationFailed(path.error.issues, params);
  if (!body.success) return validationFailed(body.error.issues, raw);
  const replayed = replay(key, raw);
  if (replayed instanceof Response) return replayed;
  const answer = replayed ?? run(documents.get(path.data.documentId), body.data);
  if (answer instanceof Response) return answer;
  intents.set(key, { body: JSON.stringify(raw), answer });
  return HttpResponse.json(answer);
}

function confirm(doc: DocumentDto | undefined, body: ConfirmDocument): Response | DocumentDto {
  if (doc !== undefined && (doc.extraction.state === 'queued' || doc.extraction.state === 'running')) {
    return error(409, 'EXTRACTION_IN_PROGRESS', EXTRACTION_IN_PROGRESS_MESSAGE);
  }
  if (doc !== undefined && doc.findingCounts.blocking > 0) {
    return error(422, 'DOCUMENT_HAS_BLOCKING_FINDING', DOCUMENT_HAS_BLOCKING_FINDING_MESSAGE);
  }
  const refused = refusal(doc, body.version);
  if (refused !== null || doc === undefined) return refused ?? notFound();
  if (doc.status !== 'review') return doc;
  return save({ ...doc, status: 'ready', allowedActions: ['edit', 'void'], version: doc.version + 1, updatedAt: NOW });
}

// The documents of the list that pass the filters of the query.
function matches(doc: DocumentDto, filters: z.infer<typeof nextDocumentQuerySchema>): boolean {
  const q = filters.q?.toLowerCase();
  return (
    (filters.status === undefined || doc.status === filters.status) &&
    (filters.direction === undefined || doc.direction === filters.direction) &&
    (filters.kind === undefined || doc.kind === filters.kind) &&
    (filters.period === undefined || doc.accountingPeriod === filters.period) &&
    (filters.vatPeriod === undefined || doc.vatPeriod === filters.vatPeriod) &&
    (filters.categoryId === undefined || doc.lines.some((l) => l.categoryId === filters.categoryId)) &&
    (q === undefined || [doc.number, doc.counterparty.name].some((v) => v?.toLowerCase().includes(q) === true))
  );
}

export const documentHandlers = [
  http.get('*/api/v1/companies/:companyId/documents/:documentId', ({ params }) => {
    const path = documentParamsSchema.safeParse(params);
    if (!path.success) return validationFailed(path.error.issues, params);
    const doc = documents.get(path.data.documentId);
    return doc === undefined ? notFound() : HttpResponse.json(doc);
  }),

  http.patch('*/api/v1/companies/:companyId/documents/:documentId', async ({ params, request }) => {
    const path = documentParamsSchema.safeParse(params);
    const raw: unknown = await request.json().catch(() => null);
    const body = documentPatchSchema.safeParse(raw);
    if (!path.success) return validationFailed(path.error.issues, params);
    if (!body.success) return validationFailed(body.error.issues, raw);
    const doc = documents.get(path.data.documentId);
    const refused = refusal(doc, body.data.version);
    if (refused !== null || doc === undefined) return refused ?? notFound();
    // A change of a booked document sends it back for review (ADR-003 §7).
    const next = patched(doc, body.data);
    return HttpResponse.json(save(next.status === 'review' || next.status === 'uploaded' ? next : { ...next, status: 'review' }));
  }),

  http.post('*/api/v1/companies/:companyId/documents/:documentId/confirm', ({ params, request }) =>
    readAction(request, params, confirmDocumentSchema, confirm),
  ),

  http.get('*/api/v1/companies/:companyId/documents/:documentId/next', ({ params, request }) => {
    const path = documentParamsSchema.safeParse(params);
    const raw = Object.fromEntries(new URL(request.url).searchParams);
    const query = nextDocumentQuerySchema.safeParse(raw);
    if (!path.success) return validationFailed(path.error.issues, params);
    if (!query.success) return validationFailed(query.error.issues, raw);
    const order = [...documents.values()];
    const at = order.findIndex((d) => d.id === path.data.documentId);
    if (at === -1) return notFound();
    const candidates =
      query.data.step === 'prev' ? order.slice(0, at).reverse() : order.slice(at + 1);
    const next = candidates.find((d) => matches(d, query.data));
    return HttpResponse.json({ nextDocumentId: next?.id ?? null });
  }),

  http.post('*/api/v1/companies/:companyId/documents/:documentId/void', ({ params, request }) =>
    readAction(request, params, voidDocumentSchema, (doc, body) => {
      const refused = refusal(doc, body.version);
      if (refused !== null || doc === undefined) return refused ?? notFound();
      return save({
        ...doc,
        status: 'void',
        voidReason: body.reason.trim(),
        allowedActions: [],
        version: doc.version + 1,
        updatedAt: NOW,
      });
    }),
  ),
];
