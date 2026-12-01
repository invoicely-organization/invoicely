// The enums of documents, sequences, rates and units (INV-115). The statuses are CHECKs in the database (ADR-003 §1);
// the kinds of documents are also rows of the reference table `document_kinds` (ADR-003 §4).

// The kind of a document (ADR-003 §7). `sales_report` is the report under чл. 119 ЗДДС (code 81 in the sales journal).
export const DOCUMENT_KINDS = [
  'invoice',
  'debit_note',
  'credit_note',
  'protocol_117',
  'sales_report',
  'customs_declaration',
  'other',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// The status of a document in the database (ADR-003 §7). `draft` is the draft of an issued document (ADR-009 §2); an
// issued document is `ready` with `issued_at` set.
export const DOCUMENT_STATUSES = [
  'draft',
  'uploaded',
  'extracted',
  'review',
  'ready',
  'posted',
  'exported',
  'void',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

// The status of an issued document in the API of issuing (ADR-009).
export const ISSUED_DOCUMENT_STATUSES = ['draft', 'issued', 'void'] as const;
export type IssuedDocumentStatus = (typeof ISSUED_DOCUMENT_STATUSES)[number];

// The kind of a number sequence (ADR-003 §8, ADR-009): invoices and notes share `invoice`.
export const SEQUENCE_KINDS = ['invoice', 'protocol_117', 'sales_report'] as const;
export type SequenceKind = (typeof SEQUENCE_KINDS)[number];

// The source of an exchange rate (ADR-003 §20).
export const FX_RATE_SOURCES = ['ecb', 'bnb', 'fixed', 'manual'] as const;
export type FxRateSource = (typeof FX_RATE_SOURCES)[number];

// The currencies of a document: the euro and the currencies the ECB publishes a reference rate for. No lev.
export const CURRENCIES = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'JPY',
  'CZK',
  'DKK',
  'HUF',
  'PLN',
  'RON',
  'SEK',
  'NOK',
  'ISK',
  'TRY',
  'AUD',
  'CAD',
  'CNY',
  'HKD',
  'NZD',
  'SGD',
  'KRW',
  'ZAR',
  'INR',
  'BRL',
  'MXN',
  'ILS',
  'IDR',
  'MYR',
  'PHP',
  'THB',
] as const;
export type Currency = (typeof CURRENCIES)[number];

// The units of a line (ADR-003 §5 `unit_code`): codes of UN/ECE Recommendation 20, with the name and the short name
// shown on the screen and on the document.
export const UNITS = [
  { code: 'H87', name: 'брой', shortName: 'бр.' },
  { code: 'HUR', name: 'час', shortName: 'час' },
  { code: 'DAY', name: 'ден', shortName: 'ден' },
  { code: 'MON', name: 'месец', shortName: 'мес.' },
  { code: 'ANN', name: 'година', shortName: 'год.' },
  { code: 'KGM', name: 'килограм', shortName: 'кг' },
  { code: 'GRM', name: 'грам', shortName: 'г' },
  { code: 'TNE', name: 'тон', shortName: 'т' },
  { code: 'LTR', name: 'литър', shortName: 'л' },
  { code: 'MTR', name: 'метър', shortName: 'м' },
  { code: 'MTK', name: 'квадратен метър', shortName: 'м²' },
  { code: 'MTQ', name: 'кубичен метър', shortName: 'м³' },
  { code: 'KMT', name: 'километър', shortName: 'км' },
  { code: 'KWH', name: 'киловатчас', shortName: 'кВтч' },
  { code: 'SET', name: 'комплект', shortName: 'к-т' },
] as const;
export type Unit = (typeof UNITS)[number];
export type UnitCode = Unit['code'];
