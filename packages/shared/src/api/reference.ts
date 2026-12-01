import { z } from 'zod';
import { CURRENCIES, DOCUMENT_KINDS, FX_RATE_SOURCES } from '../enums.ts';
import { companyParamsSchema, fxRateSchema, listOf, localDateSchema, momentSchema, uuidSchema, vatRateBpSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The read-only reference routes of a company (INV-115; ADR-002 §9): the VAT treatments of a kind of document, the
// rate of a currency and the signed address of a file.

// The kind of a VIES report a treatment goes to (ADR-003 §4 `vies_kind`).
export const VIES_KINDS = ['goods', 'services'] as const;
export type ViesKind = (typeof VIES_KINDS)[number];

// A VAT treatment in an answer (ADR-003 §4 `vat_treatments`). `vatRateBp` is null when the supply has no rate on the
// document (without VAT or exempt) and 0 for a zero rate; `legalBasis` is the ground printed on the document (ЗДДС
// чл. 114, ал. 1, т. 12), null for a taxed supply.
export const vatTreatmentSchema = z.object({
  id: uuidSchema,
  code: z.string().min(1),
  title: z.string().min(1),
  vatRateBp: vatRateBpSchema.nullable(),
  legalBasis: z.string().min(1).nullable(),
  requiresVatNumber: z.boolean(),
  viesKind: z.enum(VIES_KINDS).nullable(),
});
export type VatTreatment = z.infer<typeof vatTreatmentSchema>;

export const vatTreatmentsQuerySchema = z.object({
  documentKind: z.enum(DOCUMENT_KINDS),
  date: localDateSchema,
});

export const fxRateQuerySchema = z.object({
  currency: z.enum(CURRENCIES),
  date: localDateSchema,
});

// The last rate with a date up to the date of the query (ADR-003 §20): units of the currency for 1 euro.
export const fxRateAnswerSchema = z.object({
  currency: z.enum(CURRENCIES),
  rate: fxRateSchema,
  rateDate: localDateSchema,
  source: z.enum(FX_RATE_SOURCES),
});
export type FxRateAnswer = z.infer<typeof fxRateAnswerSchema>;

export const fileParamsSchema = companyParamsSchema.extend({ fileId: uuidSchema });

// A signed address to a private file in Storage, valid for 5 minutes (ADR-002 §13).
export const fileDownloadUrlSchema = z.object({
  url: z.url(),
  expiresAt: momentSchema,
});
export type FileDownloadUrl = z.infer<typeof fileDownloadUrlSchema>;

export const listVatTreatments = {
  name: 'listVatTreatments',
  method: 'GET',
  path: '/companies/{companyId}/vat-treatments',
  module: 'chart',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: vatTreatmentsQuerySchema,
  response: listOf(vatTreatmentSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

export const getFxRate = {
  name: 'getFxRate',
  method: 'GET',
  path: '/companies/{companyId}/fx-rates',
  module: 'fx',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: fxRateQuerySchema,
  response: fxRateAnswerSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'FX_RATE_NOT_FOUND'],
} as const satisfies ApiRoute;

export const getFileDownloadUrl = {
  name: 'getFileDownloadUrl',
  method: 'GET',
  path: '/companies/{companyId}/files/{fileId}/download-url',
  module: 'files',
  access: 'read',
  idempotencyKey: false,
  params: fileParamsSchema,
  response: fileDownloadUrlSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'STORAGE_NOT_CONFIGURED'],
} as const satisfies ApiRoute;
