import { z } from 'zod';
import {
  CATEGORY_GROUPS,
  CURRENCIES,
  DOCUMENT_DIRECTIONS,
  DOCUMENT_KINDS,
  DOCUMENT_STATUSES,
  EXTRACTION_STATES,
  UNITS,
} from '../enums.ts';
import { COUNTRY_CODE } from './countries.ts';
import { fieldSourcesSchema, findingCountsSchema } from './document-bricks.ts';
import {
  REQUIRED_FIELD_MESSAGE,
  centsSchema,
  companyParamsSchema,
  fxRateSchema,
  listOf,
  localDateSchema,
  momentSchema,
  periodSchema,
  uuidSchema,
  vatRateBpSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The document of the work screen (INV-116; ADR-002 §8, §9 "Документи"; ADR-003 §6, §7): reading one document,
// changing its fields, confirming and voiding it, the next one in the queue (ADR-001 §9) and the categories of a line.
// The upload, the list, the AI extraction, the findings and the company memory are in their own "Договор" tasks.

// ---------------------------------------------------------------------------------------------------------------
// The errors of a field (ADR-001 §11). The code of a field error is in `params.code` of the zod issue and its text in
// `message`; the api turns them into `details.fields[]` of VALIDATION_FAILED (INV-128).

export const DOCUMENT_FIELD_ERROR_MESSAGES = {
  REQUIRED: REQUIRED_FIELD_MESSAGE,
  INVALID_DATE: 'Невалидна дата',
  INVALID_VAT_NUMBER: 'Невалиден ДДС номер',
  UNKNOWN_CATEGORY: 'Непозната категория',
  REASON_REQUIRED: 'Въведи причина',
} as const;
export type DocumentFieldErrorCode = keyof typeof DOCUMENT_FIELD_ERROR_MESSAGES | 'TOO_LONG';

// The message of TOO_LONG: the text is longer than `max` characters.
export function tooLongMessage(max: number): string {
  return `Най-много ${max} знака`;
}

// The messages of the error codes of the document routes (the table "Грешките").
export const DOCUMENT_NOT_FOUND_MESSAGE = 'Документът не е намерен';
export const DOCUMENT_VERSION_CONFLICT_MESSAGE = 'Документът е променен от друг';
export const EXTRACTION_IN_PROGRESS_MESSAGE = 'Документът още се разчита.';
export const DOCUMENT_HAS_BLOCKING_FINDING_MESSAGE =
  'Документът има блокираща находка. Поправи я или я отхвърли с причина.';
export const PERIOD_LOCKED_MESSAGE = 'Месецът е заключен';
export const DOCUMENT_VOID_MESSAGE = 'Документът е анулиран.';

// A text of at most `max` characters; a longer one is TOO_LONG.
function textUpTo(max: number) {
  return z
    .string()
    .refine((s) => s.length <= max, { error: tooLongMessage(max), params: { code: 'TOO_LONG' } })
    .meta({ maxLength: max });
}

// An accounting date YYYY-MM-DD (the brick localDateSchema); anything else is INVALID_DATE.
const documentDateSchema = z
  .string()
  .refine((s) => localDateSchema.safeParse(s).success, {
    error: DOCUMENT_FIELD_ERROR_MESSAGES.INVALID_DATE,
    params: { code: 'INVALID_DATE' },
  })
  .meta({ format: 'date' });

// ---------------------------------------------------------------------------------------------------------------
// The fields of a document.

// What the user may do with the document now; the server decides it (`book` is M4).
export const DOCUMENT_ACTIONS = ['edit', 'confirm', 'void', 'extract'] as const;
export type DocumentAction = (typeof DOCUMENT_ACTIONS)[number];

// Where the totals of the document come from (ADR-003 §7 `totals_source`).
export const TOTALS_SOURCES = ['printed', 'lines'] as const;
export type TotalsSource = (typeof TOTALS_SOURCES)[number];

// Whether the counterparty of the document is known to the company; null until INV-151.
export const COUNTERPARTY_MATCHES = ['known', 'new'] as const;
export type CounterpartyMatch = (typeof COUNTERPARTY_MATCHES)[number];

const UNIT_CODES = UNITS.map((u) => u.code);

export const documentNumberSchema = textUpTo(30);
export const vatExemptionReasonSchema = textUpTo(200);
export const lineDescriptionSchema = textUpTo(500);

// ЕИК: up to 13 digits.
export const eikSchema = z.string().regex(/^\d{1,13}$/);

// A VAT number: the two letters of the country and up to 12 characters; anything else is INVALID_VAT_NUMBER.
const VAT_NUMBER = /^[A-Z]{2}[0-9A-Z+*]{1,12}$/;
export const vatNumberSchema = z
  .string()
  .refine((s) => VAT_NUMBER.test(s), {
    error: DOCUMENT_FIELD_ERROR_MESSAGES.INVALID_VAT_NUMBER,
    params: { code: 'INVALID_VAT_NUMBER' },
  })
  .meta({ pattern: VAT_NUMBER.source });

// A country: ISO 3166-1 alpha-2 ("BG").
export const countryCodeSchema = z.string().regex(COUNTRY_CODE);

// A quantity or a unit price: decimal text with a point, up to 4 decimals (ADR-003 §1 numeric(18,4)); may be minus.
export const decimalQuantitySchema = z.string().regex(/^-?\d{1,14}(\.\d{1,4})?$/);

// The counterparty on the document: a snapshot, the address is one text (not the parts of INV-132).
export const documentCounterpartySchema = z.object({
  id: uuidSchema.nullable(),
  match: z.enum(COUNTERPARTY_MATCHES).nullable(),
  name: z.string().nullable(),
  eik: eikSchema.nullable(),
  vatNumber: vatNumberSchema.nullable(),
  country: countryCodeSchema.nullable(),
  address: z.string().nullable(),
});
export type DocumentCounterparty = z.infer<typeof documentCounterpartySchema>;

// One line of the document (ADR-003 §7 `document_lines`). The amounts are null until a human or AI fills them.
export const documentLineSchema = z.object({
  id: uuidSchema,
  lineNo: z.int().min(1),
  description: lineDescriptionSchema.nullable(),
  quantity: decimalQuantitySchema.nullable(),
  unitCode: z.enum(UNIT_CODES).nullable(),
  unitPrice: decimalQuantitySchema.nullable(),
  netCents: centsSchema.nullable(),
  vatCents: centsSchema.nullable(),
  rateBp: vatRateBpSchema.nullable(),
  categoryId: uuidSchema.nullable(),
  fieldSources: fieldSourcesSchema,
});
export type DocumentLine = z.infer<typeof documentLineSchema>;

export const MAX_DOCUMENT_LINES = 200;

export const documentFileSchema = z.object({
  id: uuidSchema,
  originalName: z.string().min(1),
  mime: z.string().min(1),
  sizeBytes: z.int().min(0),
});

export const documentExtractionSchema = z.object({
  state: z.enum(EXTRACTION_STATES),
  jobId: uuidSchema.nullable(),
});

// Whether the accounting month and the VAT month of the document are locked (ADR-005).
export const documentPeriodSchema = z.object({
  accountingLocked: z.boolean(),
  vatLocked: z.boolean(),
});

export const userRefSchema = z.object({ id: uuidSchema, name: z.string().min(1) });

// The document in every answer. A field that is not required is null when it has no value.
export const documentSchema = z.object({
  id: uuidSchema,
  version: versionSchema,
  status: z.enum(DOCUMENT_STATUSES),
  direction: z.enum(DOCUMENT_DIRECTIONS).nullable(),
  kind: z.enum(DOCUMENT_KINDS).nullable(),
  number: documentNumberSchema.nullable(),
  issueDate: localDateSchema.nullable(),
  taxEventDate: localDateSchema.nullable(),
  dueDate: localDateSchema.nullable(),
  // Computed by the server.
  accountingPeriod: periodSchema.nullable(),
  vatPeriod: periodSchema.nullable(),
  accountingPeriodNote: z.string().nullable(),
  counterparty: documentCounterpartySchema,
  currency: z.enum(CURRENCIES),
  fxRate: fxRateSchema.nullable(),
  netCents: centsSchema.nullable(),
  vatCents: centsSchema.nullable(),
  grossCents: centsSchema.nullable(),
  // Computed by the server with the rate of the document.
  netEurCents: centsSchema.nullable(),
  vatEurCents: centsSchema.nullable(),
  grossEurCents: centsSchema.nullable(),
  totalsSource: z.enum(TOTALS_SOURCES),
  vatExemptionReason: vatExemptionReasonSchema.nullable(),
  lines: z.array(documentLineSchema).max(MAX_DOCUMENT_LINES),
  fieldSources: fieldSourcesSchema,
  file: documentFileSchema.nullable(),
  extraction: documentExtractionSchema,
  findingCounts: findingCountsSchema,
  period: documentPeriodSchema,
  allowedActions: z.array(z.enum(DOCUMENT_ACTIONS)),
  voidReason: z.string().nullable(),
  createdAt: momentSchema,
  createdBy: userRefSchema,
  updatedAt: momentSchema,
});
export type Document = z.infer<typeof documentSchema>;

// ---------------------------------------------------------------------------------------------------------------
// The requests.

export const documentParamsSchema = companyParamsSchema.extend({ documentId: uuidSchema });

// The counterparty in PATCH: its data without `id` and `match` (the server finds them).
export const documentCounterpartyPatchSchema = z.strictObject({
  name: z.string().nullable().optional(),
  eik: eikSchema.nullable().optional(),
  vatNumber: vatNumberSchema.nullable().optional(),
  country: countryCodeSchema.nullable().optional(),
  address: z.string().nullable().optional(),
});

// A line in PATCH: the whole list is sent; a new line has no `id`. The sources are the server's.
export const documentLinePatchSchema = z.strictObject({
  id: uuidSchema.optional(),
  lineNo: z.int().min(1),
  description: lineDescriptionSchema.nullable(),
  quantity: decimalQuantitySchema.nullable(),
  unitCode: z.enum(UNIT_CODES).nullable(),
  unitPrice: decimalQuantitySchema.nullable(),
  netCents: centsSchema.nullable(),
  vatCents: centsSchema.nullable(),
  rateBp: vatRateBpSchema.nullable(),
  categoryId: uuidSchema.nullable(),
});

// PATCH /documents/{documentId}: the version the client saw and only the changed fields. A field the server computes
// or keeps (status, periods, euro amounts, sources, ...) is refused.
export const documentPatchSchema = z.strictObject({
  version: versionSchema,
  direction: z.enum(DOCUMENT_DIRECTIONS).nullable().optional(),
  kind: z.enum(DOCUMENT_KINDS).nullable().optional(),
  number: documentNumberSchema.nullable().optional(),
  issueDate: documentDateSchema.nullable().optional(),
  taxEventDate: documentDateSchema.nullable().optional(),
  dueDate: documentDateSchema.nullable().optional(),
  counterparty: documentCounterpartyPatchSchema.optional(),
  currency: z.enum(CURRENCIES).optional(),
  fxRate: fxRateSchema.nullable().optional(),
  netCents: centsSchema.nullable().optional(),
  vatCents: centsSchema.nullable().optional(),
  grossCents: centsSchema.nullable().optional(),
  vatExemptionReason: vatExemptionReasonSchema.nullable().optional(),
  lines: z.array(documentLinePatchSchema).max(MAX_DOCUMENT_LINES).optional(),
});
export type DocumentPatch = z.infer<typeof documentPatchSchema>;

// POST /documents/{documentId}/confirm: "За преглед" becomes "Неосчетоводен" (`ready`). `rememberCategory` asks to
// remember the category of the supplier (the memory is INV-135).
export const confirmDocumentSchema = z.object({
  version: versionSchema,
  rememberCategory: z.boolean().optional(),
});
export type ConfirmDocument = z.infer<typeof confirmDocumentSchema>;

// POST /documents/{documentId}/void: the version and the reason; an empty reason or only spaces is REASON_REQUIRED.
export const voidDocumentSchema = z.object({
  version: versionSchema,
  reason: z
    .string()
    .refine((s) => s.trim() !== '', {
      error: DOCUMENT_FIELD_ERROR_MESSAGES.REASON_REQUIRED,
      params: { code: 'REASON_REQUIRED' },
    })
    .meta({ pattern: String.raw`\S` }),
});
export type VoidDocument = z.infer<typeof voidDocumentSchema>;

// The filters of the list of documents, the same in the list and in the queue (ADR-001 §9).
export const documentFiltersSchema = z.object({
  status: z.enum(DOCUMENT_STATUSES).optional(),
  direction: z.enum(DOCUMENT_DIRECTIONS).optional(),
  kind: z.enum(DOCUMENT_KINDS).optional(),
  categoryId: uuidSchema.optional(),
  period: periodSchema.optional(),
  vatPeriod: periodSchema.optional(),
  q: z.string().optional(),
});

// The direction of the queue: `next` (J, "Потвърди и следващ") or `prev` (K); without it `next`.
export const QUEUE_STEPS = ['next', 'prev'] as const;
export type QueueStep = (typeof QUEUE_STEPS)[number];

export const nextDocumentQuerySchema = documentFiltersSchema.extend({ step: z.enum(QUEUE_STEPS).optional() });

// The next (or previous) document by the same filter and order; null after the last one.
export const nextDocumentSchema = z.object({ nextDocumentId: uuidSchema.nullable() });

// A category of a line (ADR-003 §4 `categories`, the table of Константин).
export const categorySchema = z.object({
  id: uuidSchema,
  code: z.string().min(1),
  group: z.enum(CATEGORY_GROUPS),
  title: z.string().min(1),
  requiredDocument: z.string().nullable(),
  userMessage: z.string().nullable(),
});
export type Category = z.infer<typeof categorySchema>;

export const categoriesQuerySchema = z.object({ group: z.enum(CATEGORY_GROUPS) });

// The details of VERSION_CONFLICT on a document: the current document, who changed it and when (ADR-002 §8).
export const documentVersionConflictDetailsSchema = z.object({
  current: documentSchema,
  changedBy: userRefSchema,
  changedAt: momentSchema,
});

// The details of PERIOD_LOCKED: which month of the document is locked.
export const periodLockedDetailsSchema = z.object({
  kind: z.enum(['accounting', 'vat']),
  period: periodSchema,
});

// ---------------------------------------------------------------------------------------------------------------
// The routes.

export const getDocument = {
  name: 'getDocument',
  method: 'GET',
  path: '/companies/{companyId}/documents/{documentId}',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: documentParamsSchema,
  response: documentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'DOCUMENT_NOT_FOUND'],
} as const satisfies ApiRoute;

export const updateDocument = {
  name: 'updateDocument',
  method: 'PATCH',
  path: '/companies/{companyId}/documents/{documentId}',
  module: 'documents',
  access: 'write',
  idempotencyKey: false,
  params: documentParamsSchema,
  body: documentPatchSchema,
  response: documentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'VERSION_CONFLICT', 'PERIOD_LOCKED', 'DOCUMENT_VOID', 'DOCUMENT_NOT_FOUND'],
} as const satisfies ApiRoute;

export const confirmDocument = {
  name: 'confirmDocument',
  method: 'POST',
  path: '/companies/{companyId}/documents/{documentId}/confirm',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: documentParamsSchema,
  body: confirmDocumentSchema,
  response: documentSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'FORBIDDEN',
    'DOCUMENT_NOT_FOUND',
    'VERSION_CONFLICT',
    'IDEMPOTENCY_KEY_REUSED',
    'EXTRACTION_IN_PROGRESS',
    'DOCUMENT_HAS_BLOCKING_FINDING',
    'PERIOD_LOCKED',
    'DOCUMENT_VOID',
  ],
} as const satisfies ApiRoute;

export const getNextDocument = {
  name: 'getNextDocument',
  method: 'GET',
  path: '/companies/{companyId}/documents/{documentId}/next',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: documentParamsSchema,
  query: nextDocumentQuerySchema,
  response: nextDocumentSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'DOCUMENT_NOT_FOUND'],
} as const satisfies ApiRoute;

export const voidDocument = {
  name: 'voidDocument',
  method: 'POST',
  path: '/companies/{companyId}/documents/{documentId}/void',
  module: 'documents',
  access: 'write',
  idempotencyKey: true,
  params: documentParamsSchema,
  body: voidDocumentSchema,
  response: documentSchema,
  status: 200,
  errors: [
    'VALIDATION_FAILED',
    'IDEMPOTENCY_KEY_REQUIRED',
    'FORBIDDEN',
    'DOCUMENT_NOT_FOUND',
    'VERSION_CONFLICT',
    'IDEMPOTENCY_KEY_REUSED',
    'PERIOD_LOCKED',
    'DOCUMENT_VOID',
  ],
} as const satisfies ApiRoute;

// The categories of one group, for the category of a line (ADR-002 §9 "Сметкоплан и правила").
export const listCategories = {
  name: 'listCategories',
  method: 'GET',
  path: '/companies/{companyId}/categories',
  module: 'chart',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: categoriesQuerySchema,
  response: listOf(categorySchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;
