import { z } from 'zod';
import { DOCUMENT_DIRECTIONS, DOCUMENT_KINDS } from '../enums.ts';
import { COUNTERPARTY_TYPES } from './counterparties.ts';
import { companyParamsSchema, listOf, localDateSchema, momentSchema, uuidSchema, vatRateBpSchema } from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The read-only reference routes of a company: the VAT treatments of a kind of document and the
// signed address of a file.

// The kind of a VIES report a treatment goes to (`vies_kind`).
export const VIES_KINDS = ['goods', 'services'] as const;
export type ViesKind = (typeof VIES_KINDS)[number];

// The VAT category of a treatment in an e-invoice by EN 16931 (BT-151 and BT-118; the codes are of UNCL5305, as the
// code list of EN 16931 keeps them): S a rate, Z a zero rate, E exempt, AE reverse charge, K intra-community supply,
// G export outside the EU, O not subject to VAT.
export const VAT_CATEGORIES = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O'] as const;
export type VatCategory = (typeof VAT_CATEGORIES)[number];

// A code of the reason a supply carries no VAT (BT-121, the code list VATEX of EN 16931): "VATEX-EU-IC".
export const VATEX_CODE = /^VATEX-[A-Z]{2}-[A-Z0-9/-]+$/;

// The kind of a supply without VAT (docs/research/prodazhba-bez-dds.md): `zero` a zero rate of ЗДДС глава трета and
// the intra-community supply, `abroad` a place of supply outside the country (чл. 21, ал. 2, чл. 69, ал. 2), `exempt` an
// exempt supply of глава четвърта, `reverse` a reverse charge in the country (чл. 163а). The kind sets the cell of the
// VAT return; a basis the person writes is of the kind they pick first.
export const BASIS_KINDS = ['zero', 'abroad', 'exempt', 'reverse'] as const;
export type BasisKind = (typeof BASIS_KINDS)[number];

// The longest basis for not charging VAT a person may write on a document.
export const FREE_LEGAL_BASIS_MAX_LENGTH = 500;

// A VAT treatment in an answer (`vat_treatments`). `vatRateBp` is null when the supply has no rate on the
// document (without VAT or exempt) and 0 for a zero rate; `legalBasis` is the ground printed on the document (ЗДДС
// чл. 114, ал. 1, т. 12), null for a taxed supply. `vatCategory` and `exemptionReasonCode` are what an e-invoice carries
// for it. `basisKind` is the kind of a supply without VAT, null for one with a rate and for a company that is not
// registered; `freeBasis` says its basis is not in the row but the text the person writes on the document
// (`freeLegalBasis` of the document). `counterpartyTypes` are the kinds of counterparty the choice of the VAT of a line shows it for, and
// `startsFor` those whose new line starts with it.
export const vatTreatmentSchema = z.object({
  id: uuidSchema,
  code: z.string().min(1),
  title: z.string().min(1),
  vatRateBp: vatRateBpSchema.nullable(),
  legalBasis: z.string().min(1).nullable(),
  basisKind: z.enum(BASIS_KINDS).nullable(),
  freeBasis: z.boolean(),
  requiresVatNumber: z.boolean(),
  viesKind: z.enum(VIES_KINDS).nullable(),
  vatCategory: z.enum(VAT_CATEGORIES).nullable(),
  exemptionReasonCode: z.string().regex(VATEX_CODE).nullable(),
  counterpartyTypes: z.array(z.enum(COUNTERPARTY_TYPES)),
  startsFor: z.array(z.enum(COUNTERPARTY_TYPES)),
});
export type VatTreatment = z.infer<typeof vatTreatmentSchema>;

// `direction`: the treatments of a sale (when it is not given) or of an expense. An expense has the same five for
// every kind and every supplier.
export const vatTreatmentsQuerySchema = z.object({
  documentKind: z.enum(DOCUMENT_KINDS),
  date: localDateSchema,
  direction: z.enum(DOCUMENT_DIRECTIONS).optional(),
});

export const fileParamsSchema = companyParamsSchema.extend({ fileId: uuidSchema });

// A signed address to a private file in Storage, valid for 5 minutes: the browser never reads Storage itself (ADR-0005).
export const fileDownloadUrlSchema = z.object({
  url: z.url(),
  expiresAt: momentSchema,
});
export type FileDownloadUrl = z.infer<typeof fileDownloadUrlSchema>;

export const listVatTreatments = {
  name: 'listVatTreatments',
  method: 'GET',
  path: '/companies/{companyId}/vat-treatments',
  module: 'documents',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  query: vatTreatmentsQuerySchema,
  response: listOf(vatTreatmentSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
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
