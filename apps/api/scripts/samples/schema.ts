// The zod schema of samples.json: the true values of every sample document, by which the tests know what
// the AI has to read. It is a fixture of apps/api, not the contract of the AI output (`ExtractionOutput` in
// packages/shared).
import { DOCUMENT_DIRECTIONS, DOCUMENT_KINDS } from '@invoicely/shared';
import { z } from 'zod';

const cents = z.number().int();
const eik = z.string().regex(/^(\d{9})?$/, 'an EIK is 9 digits, or empty when the party has none');

// The findings a sample is made to give (the codes of the checks of the documents).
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
  // The address as the document prints it, on one line; and in the parts a counterparty keeps it in. A part the
  // document does not print is empty.
  address: z.string().min(1),
  street: z.string(),
  streetNumber: z.string(),
  city: z.string(),
  postalCode: z.string(),
  region: z.string(),
});

const lineSchema = z.strictObject({
  description: z.string().min(1),
  quantity: z.number().positive(),
  unitPriceCents: cents,
  netCents: cents,
  vatRateBp: z.number().int().min(0),
  vatCents: cents,
});

// The fields of a document that are hard to read in its image on purpose (a smudge over a digit).
export const SAMPLE_SMUDGED = ['number'] as const;

// A document the AI can read. The totals are the printed ones (for an expense the printed sums lead, ADR-0006), so
// they may differ from the sum of the lines when the sample is made to.
const documentFields = {
  kind: z.enum(DOCUMENT_KINDS),
  direction: z.enum(DOCUMENT_DIRECTIONS),
  number: z.string().min(1),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  supplier: supplierSchema,
  buyer: buyerSchema,
  currency: z.enum(['EUR', 'USD']),
  lines: z.array(lineSchema).min(1),
  netCents: cents,
  vatCents: cents,
  grossCents: cents,
  expectedFindings: z.array(z.enum(SAMPLE_FINDINGS)),
  // The value given here is the true one; the scan is right to doubt it or to leave it empty with a note.
  smudged: z.array(z.enum(SAMPLE_SMUDGED)).min(1).optional(),
  // Where the fields of the document are on its sheet (the first of its pages): `sheet` is the size of the sheet in the
  // units of the places (points of a PDF, pixels of a picture), `fields` a rectangle for each field of the form of an
  // expense the sheet prints. A document without it gives no places, as a scan that knows none.
  places: z
    .strictObject({
      sheet: z.strictObject({ width: z.number().positive(), height: z.number().positive() }),
      fields: z.record(z.string(), z.strictObject({ x: z.number().min(0), y: z.number().min(0), width: z.number().positive(), height: z.number().positive() })),
    })
    .optional(),
};

const readableSampleSchema = z.strictObject({ file: z.string().min(1), readable: z.literal(true), ...documentFields });

// A file with several documents, one after another: each with the pages of the file that are its own, from 1.
const multiSampleSchema = z.strictObject({
  file: z.string().min(1),
  readable: z.literal(true),
  documents: z.array(z.strictObject({ pages: z.array(z.number().int().min(1)).min(1), ...documentFields })).min(2),
});

// A file with nothing to read (a blank page).
const unreadableSampleSchema = z.strictObject({
  file: z.string().min(1),
  readable: z.literal(false),
});

export const sampleSchema = z.union([readableSampleSchema, multiSampleSchema, unreadableSampleSchema]);

export const samplesManifestSchema = z.array(sampleSchema);

export type Sample = z.infer<typeof sampleSchema>;
export type ReadableSample = z.infer<typeof readableSampleSchema>;
export type SampleParty = z.infer<typeof buyerSchema>;
export type SampleSupplier = z.infer<typeof supplierSchema>;
export type SampleLine = z.infer<typeof lineSchema>;
