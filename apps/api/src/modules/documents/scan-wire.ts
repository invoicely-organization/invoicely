import { EXPENSE_TREATMENT_CODES } from '@invoicely/domain/expense';
import { z } from 'zod';
import type { ScanPage, ScanResult, ScannedDocument } from './expense-scanner.js';

// The answer the model gives, by a JSON schema (structured outputs), and how it becomes the result of a scan. The
// schema is written for the limits of structured outputs (platform.claude.com/docs/en/build-with-claude/
// structured-outputs, „JSON Schema limitations“ and „Schema complexity limits“, read again 18.12.2026): every object closes
// its keys (`additionalProperties: false`), every property is required and none is a union (a request may have at most
// 24 optional parameters and 16 with a union type), so „nothing“ is an empty text, an empty list or page 0, never
// null; no limits on numbers or texts; no recursion. scan-wire.test.ts holds the schema to those limits. What the schema
// cannot say (a date is a date, a sum is a number, a place is on its page) is checked in the code, once more. What each
// field holds and in what format is said in the prompt (scan-prompt.ts): the schema says only the shape.

// The treatments of a line by rate, by the names the model gives, and the codes of the reference table they stand for.
export const WIRE_TREATMENTS = {
  vat_20: 'expense_standard_20',
  vat_9: 'expense_reduced_9',
  vat_0: 'expense_zero_0',
  reverse_charge: 'expense_reverse_charge',
  no_vat: 'expense_no_vat',
} as const satisfies Record<string, (typeof EXPENSE_TREATMENT_CODES)[number]>;
const WIRE_TREATMENT_NAMES = ['vat_20', 'vat_9', 'vat_0', 'reverse_charge', 'no_vat'] as const satisfies readonly (keyof typeof WIRE_TREATMENTS)[];
// `unclear`: an invoice or a note, but which of the three cannot be told from the document. The kind is then left
// empty for a person to choose, never taken for an invoice. `other`: not such a document at all.
const WIRE_DOCUMENT_TYPES = ['invoice', 'credit_note', 'debit_note', 'unclear', 'other'] as const;

// The fields of a document that are read with their place on the page, in the order of the answer.
const WIRE_FIELDS = [
  'number', 'issue_date', 'tax_event_date', 'due_date', 'supplier_name', 'supplier_eik', 'supplier_vat_number', 'supplier_country',
  'supplier_address', 'supplier_street', 'supplier_street_number', 'supplier_city', 'supplier_postal_code', 'supplier_region', 'supplier_iban', 'recipient_name', 'recipient_eik', 'recipient_vat_number', 'currency', 'total',
  'corrected_invoice_number', 'corrected_invoice_date', 'description',
] as const;

const FIELD_REF = { $ref: '#/$defs/field' } as const;
const closed = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

/** The JSON schema of the answer, as it is sent in `output_config.format`. */
export const SCAN_OUTPUT_SCHEMA = {
  ...closed({
    documents: {
      type: 'array',
      description: 'Документите във файла, в реда на страниците им. Поне един.',
      minItems: 1,
      items: closed({
        pages: { type: 'array', items: { type: 'integer' }, description: 'Номерата на страниците на този документ, от 1.' },
        document_type: { type: 'string', enum: WIRE_DOCUMENT_TYPES },
        document_type_name: { type: 'string', description: 'При other: какво е документът. При unclear: защо видът не се чете. Иначе празен текст.' },
        ...Object.fromEntries(WIRE_FIELDS.map((name) => [name, FIELD_REF])),
        vat_lines: {
          type: 'array',
          description: 'По един ред за всяка ставка или основание в документа.',
          items: closed({ treatment: { type: 'string', enum: WIRE_TREATMENT_NAMES }, base: FIELD_REF, vat: FIELD_REF }),
        },
        note: { type: 'string', description: 'Обща бележка за целия документ. Иначе празен текст.' },
      }),
    },
  }),
  $defs: {
    field: closed({
      value: { type: 'string', description: 'Стойността в искания формат. Празен текст, когато я няма в документа или не се чете.' },
      page: { type: 'integer', description: 'Страницата, на която е стойността. 0, когато мястото не е известно или стойността я няма.' },
      x: { type: 'integer', description: 'Ляв ръб на правоъгълника около стойността, в пиксели на изображението на страницата.' },
      y: { type: 'integer', description: 'Горен ръб на правоъгълника, в пиксели.' },
      width: { type: 'integer', description: 'Ширина на правоъгълника, в пиксели.' },
      height: { type: 'integer', description: 'Височина на правоъгълника, в пиксели.' },
      note: { type: 'string', description: 'Кратка бележка на български, когато стойността не се чете или има съмнение. Иначе празен текст.' },
      options: { type: 'array', items: { type: 'string' }, description: 'Възможните стойности, когато има колебание между две или три. Иначе празен списък.' },
    }),
  },
};

// The same shape, for the code: the answer of the model is checked by it before anything of it is used.
const field = z.object({ value: z.string(), page: z.int(), x: z.int(), y: z.int(), width: z.int(), height: z.int(), note: z.string(), options: z.array(z.string()) });
type WireField = z.infer<typeof field>;

const wireDocument = z.object({
  pages: z.array(z.int()),
  // The API does not hold the case of an enum value: it is compared without it.
  document_type: z.preprocess((value) => (typeof value === 'string' ? value.toLowerCase() : value), z.enum(WIRE_DOCUMENT_TYPES)),
  document_type_name: z.string(),
  number: field,
  issue_date: field,
  tax_event_date: field,
  due_date: field,
  supplier_name: field,
  supplier_eik: field,
  supplier_vat_number: field,
  supplier_country: field,
  supplier_address: field,
  supplier_street: field,
  supplier_street_number: field,
  supplier_city: field,
  supplier_postal_code: field,
  supplier_region: field,
  supplier_iban: field,
  recipient_name: field,
  recipient_eik: field,
  recipient_vat_number: field,
  currency: field,
  total: field,
  corrected_invoice_number: field,
  corrected_invoice_date: field,
  description: field,
  vat_lines: z.array(
    z.object({
      treatment: z.preprocess((value) => (typeof value === 'string' ? value.toLowerCase() : value), z.enum(WIRE_TREATMENT_NAMES)),
      base: field,
      vat: field,
    }),
  ),
  note: z.string(),
});

export const wireScanSchema = z.object({ documents: z.array(wireDocument).min(1) });
export type WireScan = z.infer<typeof wireScanSchema>;

/**
 * A sum as the model gives it, in cents: „1234.56“, and, since a document prints it otherwise, „1 234,56“ and
 * „1,234.56“ too. Null: not a sum.
 */
export function centsOf(text: string): number | null {
  const tight = text.replace(/[\s\u00a0\u202f']/g, '');
  // With a separator of the thousands the cents are two digits or none; without one, one or two.
  const match = /^(-?)(\d{1,3}(?:[.,]\d{3})+)(?:[.,](\d{2}))?$/.exec(tight) ?? /^(-?)(\d+)(?:[.,](\d{1,2}))?$/.exec(tight);
  if (match === null) return null;
  const [, sign = '', whole = '', fraction = ''] = match;
  const cents = Number(whole.replace(/[.,]/g, '')) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (sign === '-' ? -cents : cents) : null;
}

const NOT_A_SUM_NOTE = (read: string): string => `Сумата „${read}“ не се чете като число. Попълни я по снимката.`;

/** The answer of the model as the result of a scan. `pages` are the pages that were sent: a place is kept within its page. */
export function scanResultOf(wire: WireScan, pages: readonly ScanPage[]): ScanResult {
  const sizes = new Map(pages.map((page) => [page.pageNumber, page]));

  // A place the model gave, cut to its page; null when it gave none, or one that is not on a page that was sent.
  const boxOf = (one: WireField) => {
    const page = sizes.get(one.page);
    if (page === undefined || one.width <= 0 || one.height <= 0) return null;
    const x = Math.min(Math.max(one.x, 0), page.width);
    const y = Math.min(Math.max(one.y, 0), page.height);
    const width = Math.min(one.width, page.width - x);
    const height = Math.min(one.height, page.height - y);
    return width <= 0 || height <= 0 ? null : { page: one.page, x, y, width, height };
  };
  // The values the model hesitates between, each as the value of the field is given (`as`); one that is not such a
  // value is dropped, never guessed.
  const rest = <Value>(one: WireField, as: (option: string) => Value | null) => {
    const options = one.options.map((option) => as(option.trim())).filter((option) => option !== null);
    return { box: boxOf(one), note: one.note.trim() === '' ? null : one.note.trim(), ...(options.length === 0 ? {} : { options }) };
  };
  const text = (one: WireField) => ({ value: one.value.trim() === '' ? null : one.value.trim(), ...rest(one, (option) => (option === '' ? null : option)) });
  // A sum to choose from is in cents, as the sum itself.
  const sum = (one: WireField) => {
    const read = one.value.trim();
    const value = read === '' ? null : centsOf(read);
    const kept = rest(one, centsOf);
    return { value, ...kept, note: read !== '' && value === null ? (kept.note ?? NOT_A_SUM_NOTE(read)) : kept.note };
  };

  const documents = wire.documents.map((document): ScannedDocument => {
    // A kind the model could not tell is no kind, with what it said of it as the note; nothing is taken for an invoice.
    const kind = document.document_type === 'other' || document.document_type === 'unclear' ? null : document.document_type;
    const kindNote = document.document_type === 'unclear' && document.document_type_name.trim() !== '' ? document.document_type_name.trim() : null;
    // The pages of the document among the ones that were sent; a document that names none is of all of them.
    const own = [...new Set(document.pages.filter((page) => sizes.has(page)))].sort((a, b) => a - b);
    return {
      pages: own.length === 0 ? pages.map((page) => page.pageNumber) : own,
      kind: { value: kind, box: null, note: kindNote },
      number: text(document.number),
      issueDate: text(document.issue_date),
      taxEventDate: text(document.tax_event_date),
      dueDate: text(document.due_date),
      supplier: {
        name: text(document.supplier_name),
        eik: text(document.supplier_eik),
        vatNumber: text(document.supplier_vat_number),
        country: text(document.supplier_country),
        address: text(document.supplier_address),
        // The parts of the address as the model gave them: the line above is never split here.
        street: text(document.supplier_street),
        streetNumber: text(document.supplier_street_number),
        city: text(document.supplier_city),
        postalCode: text(document.supplier_postal_code),
        region: text(document.supplier_region),
        iban: text(document.supplier_iban),
      },
      recipient: { name: text(document.recipient_name), eik: text(document.recipient_eik), vatNumber: text(document.recipient_vat_number) },
      currency: text(document.currency),
      rateLines: document.vat_lines.map((line) => ({
        treatment: { value: WIRE_TREATMENTS[line.treatment], box: null, note: null },
        netCents: sum(line.base),
        vatCents: sum(line.vat),
      })),
      grossCents: sum(document.total),
      correctedInvoice: { number: text(document.corrected_invoice_number), issueDate: text(document.corrected_invoice_date) },
      description: text(document.description),
      note: document.note.trim() === '' ? null : document.note.trim(),
      notInvoice: document.document_type === 'other' ? document.document_type_name.trim() : null,
    };
  });
  return { documents };
}
