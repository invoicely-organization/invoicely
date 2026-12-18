// The enums of documents, sequences, rates and units. The statuses are CHECKs in the database; the kinds of documents
// are also rows of the reference table `document_kinds`.

// The kind of a document. `sales_report` is the report under чл. 119 ЗДДС (code 81 in the sales journal). A proforma
// is not a tax document: it is never in a VAT journal.
export const DOCUMENT_KINDS = [
  'invoice',
  'debit_note',
  'credit_note',
  'proforma',
  'protocol_117',
  'sales_report',
  'customs_declaration',
  'other',
  // A cash register receipt („Касов бон“): without it a receipt and a contract are the same `other`.
  'receipt',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// The direction of a document, as GLOSSARY.md names it: a sale („Продажба“) or an expense („Разход“).
export const DOCUMENT_DIRECTIONS = ['sale', 'expense'] as const;
export type DocumentDirection = (typeof DOCUMENT_DIRECTIONS)[number];

// Where a document came from (`source`).
export const DOCUMENT_SOURCES = ['upload', 'issued', 'import'] as const;
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number];

// The status of a document in the database. `draft` is the draft of an issued document; an issued document is `ready`
// with `issued_at` set. An expense has the four statuses of GLOSSARY.md: `scanning` („Сканира се“),
// `awaiting_confirmation` („Чака потвърждение“), `confirmed` („Потвърден“) and `rejected` („Отхвърлен“).
export const DOCUMENT_STATUSES = [
  'draft',
  'scanning',
  'awaiting_confirmation',
  'confirmed',
  'rejected',
  'ready',
  'posted',
  'exported',
  'void',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

// The status of an issued document in the API of issuing.
export const ISSUED_DOCUMENT_STATUSES = ['draft', 'issued', 'void'] as const;
export type IssuedDocumentStatus = (typeof ISSUED_DOCUMENT_STATUSES)[number];

// What a row of the register of the sales documents says about its document: its status, and for an issued one
// whether it is paid; „Просрочена“ is an issued unpaid document with a due date in the past.
export const SALES_DOCUMENT_STATES = ['draft', 'unpaid', 'overdue', 'paid', 'voided'] as const;
export type SalesDocumentState = (typeof SALES_DOCUMENT_STATES)[number];

// The two filters of the register, one choice of each: by kind („Фактури“, „Известия“: the credit and the debit notes,
// „Проформи“) and by state („Неплатени“: issued and not paid, the overdue ones too, „Чернови“, „Анулирани“).
export const SALES_DOCUMENT_KIND_FILTERS = ['invoice', 'notes', 'proforma'] as const;
export type SalesDocumentKindFilter = (typeof SALES_DOCUMENT_KIND_FILTERS)[number];
export const SALES_DOCUMENT_STATE_FILTERS = ['unpaid', 'draft', 'voided'] as const;
export type SalesDocumentStateFilter = (typeof SALES_DOCUMENT_STATE_FILTERS)[number];

// How a sales document is paid: by bank transfer, in cash or with a card. It is printed on the document and goes into
// the e-invoice.
export const PAYMENT_METHODS = ['bank_transfer', 'cash', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// The kind of a number sequence: invoices and notes share `invoice`, the proformas have their own (ADR-0001).
export const SEQUENCE_KINDS = ['invoice', 'proforma'] as const;
export type SequenceKind = (typeof SEQUENCE_KINDS)[number];

// The source of an exchange rate.
export const FX_RATE_SOURCES = ['ecb', 'bnb', 'fixed', 'manual'] as const;
export type FxRateSource = (typeof FX_RATE_SOURCES)[number];

// Which rate turns the sums of a document in another currency into euro: the last one the ECB published on the date of
// its tax event or before it, or, for a note only, the rate its invoice was issued with (ADR-0006).
export const RATE_BASES = ['tax_event_date', 'invoice'] as const;
export type RateBasis = (typeof RATE_BASES)[number];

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

// The currency every sum is also kept in (ADR-0006): a document in it needs no rate.
export const EURO = 'EUR' satisfies Currency;

// The lev: no sale is in it, but a supplier's document from before the euro (or one that prints leva only) is an
// expense in leva. Its sums become euro by the fixed rate of the lev (LEV_PER_EURO of packages/domain), never by a rate
// of the ECB (ADR-0006).
export const LEV = 'BGN';

// The currencies of an expense: the euro, the lev, then the other currencies of a document.
export const EXPENSE_CURRENCIES = [EURO, LEV, ...CURRENCIES.filter((currency) => currency !== EURO)] as const;

// The units of a line (`unit_code`): codes of UN/ECE Recommendation 20, with the name and the short name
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
