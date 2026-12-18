import { SCAN_OFF_NOTE } from '@invoicely/domain/expense';
import { EXPENSE_KINDS } from '@invoicely/shared';
import { z } from 'zod';

// The scanner of an expense: one interface (the spec „Сканирането“). In go the pages of the file as images and the
// data of the own company; out comes a result by a schema. The real one asks Claude; without a key for the AI the api
// uses `OffScanner`, and a test gives its own.

// A page of the file as the scanner gets it: the image the screen shows too, so a place on it is the same for both.
export interface ScanPage {
  readonly pageNumber: number;
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

export interface ScanInput {
  // The first pages of the file (at most SCAN_MAX_PAGES), in order.
  readonly pages: readonly ScanPage[];
  // How many pages the file has; more than `pages` when the file is longer than the scan reads.
  readonly pageCount: number;
  // The own company: the recipient the document should name.
  readonly company: { readonly name: string; readonly eik: string | null; readonly vatNumber: string | null };
  // The file the pages are of, by the sha256 of its bytes: a scanner of local work knows a sample file by it. The
  // scanner that asks Claude does not send it.
  readonly file: { readonly sha256: string };
}

// The model refused to read the file (`stop_reason: "refusal"`): another attempt would be refused too, so the scan
// counts as failed at once.
export class ScanRefusedError extends Error {
  constructor(category: string | null) {
    super(`The model refused the scan${category === null ? '' : ` (${category})`}`);
  }
}

// A file is scanned up to its twentieth page.
export const SCAN_MAX_PAGES = 20;

// Where a field is on its page: a rectangle in pixels of the image of the page.
const boxSchema = z.object({ page: z.int().min(1), x: z.number(), y: z.number(), width: z.number(), height: z.number() });

// A field as the scan read it: the value (null when it is not there or cannot be read), where it is on the page when
// the scan knows, a note when it is empty or doubtful, and the values the scan hesitates between, each as the value is.
function scanned<Value extends z.ZodType>(value: Value) {
  return z.object({
    value: value.nullable(),
    box: boxSchema.nullable(),
    note: z.string().nullable(),
    options: z.array(value).optional(),
  });
}
const text = scanned(z.string());
// A date as the scan read it: the rule of the expense takes only one that is a date (YYYY-MM-DD).
const day = text;
const cents = scanned(z.int());

// One document the scan found in the file, with the pages that are its own.
export const scannedDocumentSchema = z.object({
  pages: z.array(z.int().min(1)).min(1),
  kind: scanned(z.enum(EXPENSE_KINDS)),
  number: text,
  issueDate: day,
  taxEventDate: day,
  dueDate: day,
  // `address`: as printed, on one line; then the same address in the parts a counterparty keeps it in.
  supplier: z.object({ name: text, eik: text, vatNumber: text, country: text, address: text, street: text, streetNumber: text, city: text, postalCode: text, region: text, iban: text }),
  recipient: z.object({ name: text, eik: text, vatNumber: text }),
  currency: text,
  // One line for each rate or ground printed in the document: the base and the VAT, in cents of its currency.
  rateLines: z.array(z.object({ treatment: text, netCents: cents, vatCents: cents })),
  grossCents: cents,
  // Of a note: the invoice it is to.
  correctedInvoice: z.object({ number: text, issueDate: day }),
  description: text,
  // A note for the whole document („сканирането не е включено“).
  note: z.string().nullable(),
  // What the document is, when it is not an invoice or a note („касова бележка“); null: it is one.
  notInvoice: z.string().nullable(),
});
export type ScannedDocument = z.infer<typeof scannedDocumentSchema>;

// One or more documents, each with its pages.
export const scanResultSchema = z.object({ documents: z.array(scannedDocumentSchema).min(1) });
export type ScanResult = z.infer<typeof scanResultSchema>;

export interface ExpenseScanner {
  // The scan is not on (an api without a key for the AI): no file is read, and nothing of an expense is replaced.
  readonly off?: boolean;
  scan(input: ScanInput): Promise<ScanResult>;
}

export const EXPENSE_SCANNER = Symbol('EXPENSE_SCANNER');

const UNREAD = { value: null, box: null, note: null };

/** A document of the pages `pages` with nothing read, and a note for the whole of it. */
export function unreadDocument(pages: readonly number[], note: string): ScannedDocument {
  return {
    pages: [...pages],
    kind: UNREAD,
    number: UNREAD,
    issueDate: UNREAD,
    taxEventDate: UNREAD,
    dueDate: UNREAD,
    supplier: { name: UNREAD, eik: UNREAD, vatNumber: UNREAD, country: UNREAD, address: UNREAD, street: UNREAD, streetNumber: UNREAD, city: UNREAD, postalCode: UNREAD, region: UNREAD, iban: UNREAD },
    recipient: { name: UNREAD, eik: UNREAD, vatNumber: UNREAD },
    currency: UNREAD,
    rateLines: [],
    grossCents: UNREAD,
    correctedInvoice: { number: UNREAD, issueDate: UNREAD },
    description: UNREAD,
    note,
    notInvoice: null,
  };
}

// The scanner of an api without a key for the AI: it reads nothing. The file is one document with empty fields and
// the note that the scan is not on, so the upload works and a person fills the expense in.
export class OffScanner implements ExpenseScanner {
  readonly off = true;
  scan(input: ScanInput): Promise<ScanResult> {
    return Promise.resolve({ documents: [unreadDocument(input.pages.map((page) => page.pageNumber), SCAN_OFF_NOTE.text)] });
  }
}
