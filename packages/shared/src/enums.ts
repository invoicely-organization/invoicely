// The enums of documents, sequences, rates and units. The statuses are CHECKs in the database; the kinds of documents
// are also rows of the reference table `document_kinds`.

// The kind of a document. `sales_report` is the report under чл. 119 ЗДДС (code 81 in the sales journal).
export const DOCUMENT_KINDS = [
  'invoice',
  'debit_note',
  'credit_note',
  'protocol_117',
  'sales_report',
  'customs_declaration',
  'other',
  // A cash register receipt („Касов бон“): without it a receipt and a contract are the same `other`.
  'receipt',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// The direction of a document: a purchase („Покупка“) or a sale („Продажба“).
export const DOCUMENT_DIRECTIONS = ['incoming', 'outgoing'] as const;
export type DocumentDirection = (typeof DOCUMENT_DIRECTIONS)[number];

// Where a document came from (`source`).
export const DOCUMENT_SOURCES = ['upload', 'issued', 'import'] as const;
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number];

// The role of a member of a workspace, here so the schemas of the contract (GET /me, the members of a workspace) use
// it.
export const WORKSPACE_MEMBER_ROLES = ['workspace_owner', 'accountant'] as const;
export type WorkspaceMemberRole = (typeof WORKSPACE_MEMBER_ROLES)[number];

// The role of a user in one company: `accountant` works with the company, `company_owner` only views his own (after
// v1). The table company_access keeps it.
export const COMPANY_ACCESS_ROLES = ['accountant', 'company_owner'] as const;
export type CompanyAccessRole = (typeof COMPANY_ACCESS_ROLES)[number];

// The kind of an invitation: to the workspace (`accountant`, in v1 always with all companies and the
// rights of the one who invites) or as the owner of exactly one company (`company_owner`). The table invitations
// keeps it.
export const INVITATION_ROLES = ['accountant', 'company_owner'] as const;
export type InvitationRole = (typeof INVITATION_ROLES)[number];

// The status of a document in the database. `draft` is the draft of an issued document; an issued document is `ready` with `issued_at` set.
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

// The status of an issued document in the API of issuing.
export const ISSUED_DOCUMENT_STATUSES = ['draft', 'issued', 'void'] as const;
export type IssuedDocumentStatus = (typeof ISSUED_DOCUMENT_STATUSES)[number];

// The kind of a number sequence: invoices and notes share `invoice` (ADR-0001).
export const SEQUENCE_KINDS = ['invoice', 'protocol_117', 'sales_report'] as const;
export type SequenceKind = (typeof SEQUENCE_KINDS)[number];

// The source of an exchange rate.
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
