import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

// The made-up sample documents of the repo (apps/api/fixtures/documents/samples) and what each holds (samples.json),
// as the scan needs them: the scanner of local work answers with them, and the command for the accuracy measures the
// model against them. Only the fields the scan reads are taken; scripts/samples keeps the whole shape.

/** Where the sample files are, from the built api and from its sources alike. */
export const SAMPLES_DIR = join(__dirname, '../../../fixtures/documents/samples');

// The documents of „Фючър Екс“, the company of the seed (tools/staging/seed.mjs), with their own samples.json: they
// name it as the recipient. The scanner of local work knows them; the accuracy is not measured on them.
export const FUTUREX_SAMPLES_DIR = join(SAMPLES_DIR, 'futurex');

// The own company of the samples: the buyer most of them name.
export const SAMPLE_COMPANY = { name: 'Примерна Фирма ЕООД', eik: '999000113', vatNumber: 'BG999000113' } as const;

const party = z.object({ name: z.string(), eik: z.string(), vatNumber: z.string() });
const documentFields = {
  kind: z.enum(['invoice', 'credit_note', 'debit_note', 'receipt']),
  number: z.string(),
  issueDate: z.string(),
  // The address as the document prints it, on one line, and in the parts a counterparty keeps it in (empty: the
  // document does not print that part).
  supplier: party.extend({ country: z.string(), address: z.string(), street: z.string(), streetNumber: z.string(), city: z.string(), postalCode: z.string(), region: z.string() }),
  buyer: party,
  currency: z.string(),
  lines: z.array(z.object({ description: z.string(), netCents: z.int(), vatRateBp: z.int(), vatCents: z.int() })).min(1),
  netCents: z.int(),
  vatCents: z.int(),
  grossCents: z.int(),
  // The fields the image hides on purpose: the value here is the true one.
  smudged: z.array(z.string()).optional(),
  // Where the fields are on the sheet of the document (the first of its pages): rectangles in the units `sheet` is
  // measured in, by the name of the field of the form. Without it the document gives no places.
  places: z.object({ sheet: z.object({ width: z.number().positive(), height: z.number().positive() }), fields: z.record(z.string(), z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })) }).optional(),
};
const sampleDocument = z.object(documentFields);
export type SampleDocument = z.infer<typeof sampleDocument>;

const sampleFile = z.union([
  z.object({ file: z.string(), readable: z.literal(true), ...documentFields }),
  z.object({ file: z.string(), readable: z.literal(true), documents: z.array(sampleDocument.extend({ pages: z.array(z.int().min(1)).min(1) })).min(2) }),
  z.object({ file: z.string(), readable: z.literal(false) }),
]);

export interface SampleFile {
  readonly file: string;
  // The documents of the file with their pages; `pages` null: the whole file. Empty: the file cannot be read.
  readonly documents: readonly (SampleDocument & { readonly pages: readonly number[] | null })[];
}

export async function readSamples(dir: string = SAMPLES_DIR): Promise<SampleFile[]> {
  const parsed = z.array(sampleFile).parse(JSON.parse(await readFile(join(dir, 'samples.json'), 'utf8')));
  return parsed.map((sample): SampleFile => {
    if (!sample.readable) return { file: sample.file, documents: [] };
    if ('documents' in sample) return { file: sample.file, documents: sample.documents };
    return { file: sample.file, documents: [{ ...sampleDocument.parse(sample), pages: null }] };
  });
}

export async function sha256OfSample(dir: string, file: string): Promise<string> {
  return createHash('sha256').update(await readFile(join(dir, file))).digest('hex');
}

// A line by rate as a document prints it: the treatment by the code of the reference table, the base and the VAT.
export interface SampleRateLine {
  readonly treatment: 'expense_standard_20' | 'expense_reduced_9' | 'expense_reverse_charge' | 'expense_no_vat';
  readonly netCents: number;
  readonly vatCents: number;
}

/**
 * The lines by rate a document prints. With one rate they are its printed base and VAT (which lead, even when they
 * are not the sum of its lines: faktura-greshen-sbor.pdf); with several, the sums of the lines of each rate. A line
 * without VAT from a supplier abroad is a reverse charge; from a Bulgarian one, a supply without VAT.
 */
export function rateLinesOf(document: SampleDocument): SampleRateLine[] {
  const treatmentOf = (rateBp: number): SampleRateLine['treatment'] => {
    if (rateBp === 2000) return 'expense_standard_20';
    if (rateBp === 900) return 'expense_reduced_9';
    if (rateBp === 0) return document.supplier.country === 'BG' ? 'expense_no_vat' : 'expense_reverse_charge';
    throw new Error(`A sample has a rate the scan does not know: ${rateBp}`);
  };
  const rates = [...new Set(document.lines.map((line) => line.vatRateBp))];
  const [only] = rates;
  if (rates.length === 1 && only !== undefined) return [{ treatment: treatmentOf(only), netCents: document.netCents, vatCents: document.vatCents }];
  return rates.map((rateBp) => {
    const lines = document.lines.filter((line) => line.vatRateBp === rateBp);
    return { treatment: treatmentOf(rateBp), netCents: lines.reduce((sum, line) => sum + line.netCents, 0), vatCents: lines.reduce((sum, line) => sum + line.vatCents, 0) };
  });
}
