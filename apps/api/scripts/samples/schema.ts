// The zod schema of samples.json (INV-118 К5): the true values of every sample document, by which the tests know what
// the AI has to read. It is a fixture of apps/api, not the contract of the AI output (`ExtractionOutput` in
// packages/shared, INV-112).
import { DOCUMENT_DIRECTIONS, DOCUMENT_KINDS } from '@invoicely/shared';
import { z } from 'zod';

const cents = z.number().int();
const eik = z.string().regex(/^(\d{9})?$/, 'an EIK is 9 digits, or empty when the party has none');

// The findings a sample is made to give (the codes of the checks of the documents, ADR-010).
export const SAMPLE_FINDINGS = ['doc.arithmetic', 'doc.wrong-buyer', 'doc.missing-vat-number'] as const;

// An identifier the document does not have is the empty string.
const buyerSchema = z.strictObject({
  name: z.string(),
  eik,
  vatNumber: z.string(),
});

const supplierSchema = z.strictObject({
  name: z.string().min(1),
  eik,
  vatNumber: z.string(),
  country: z.string().regex(/^[A-Z]{2}$/),
});

const lineSchema = z.strictObject({
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitPriceCents: cents,
  netCents: cents,
  vatRateBp: z.number().int().min(0),
  vatCents: cents,
});

// A document the AI can read. The totals are the printed ones (ADR-003 §7: for an incoming document they lead), so
// they may differ from the sum of the lines when the sample is made to.
const readableSampleSchema = z.strictObject({
  file: z.string().min(1),
  readable: z.literal(true),
  kind: z.enum(DOCUMENT_KINDS),
  direction: z.enum(DOCUMENT_DIRECTIONS),
  number: z.string().min(1),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  supplier: supplierSchema,
  buyer: buyerSchema,
  currency: z.literal('EUR'),
  lines: z.array(lineSchema).min(1),
  netCents: cents,
  vatCents: cents,
  grossCents: cents,
  expectedFindings: z.array(z.enum(SAMPLE_FINDINGS)),
});

// A file with nothing to read (a blank page).
const unreadableSampleSchema = z.strictObject({
  file: z.string().min(1),
  readable: z.literal(false),
});

export const sampleSchema = z.discriminatedUnion('readable', [readableSampleSchema, unreadableSampleSchema]);

export const samplesManifestSchema = z.array(sampleSchema);

export type Sample = z.infer<typeof sampleSchema>;
export type ReadableSample = z.infer<typeof readableSampleSchema>;
export type SampleParty = z.infer<typeof buyerSchema>;
export type SampleSupplier = z.infer<typeof supplierSchema>;
export type SampleLine = z.infer<typeof lineSchema>;
