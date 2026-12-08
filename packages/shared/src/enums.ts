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
  // A cash register receipt („Касов бон“, INV-104): without it a receipt and a contract are the same `other`.
  'receipt',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// The direction of a document (ADR-003 §7): a purchase („Покупка“) or a sale („Продажба“).
export const DOCUMENT_DIRECTIONS = ['incoming', 'outgoing'] as const;
export type DocumentDirection = (typeof DOCUMENT_DIRECTIONS)[number];

// Where a document came from (ADR-003 §7 `source`).
export const DOCUMENT_SOURCES = ['upload', 'issued', 'import'] as const;
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number];

// The state of the AI extraction of one document (INV-104): queued, running, done, failed, skipped because the AI
// limit is reached, AI turned off, or no extraction for this document.
export const EXTRACTION_STATES = ['queued', 'running', 'done', 'failed', 'skipped_limit', 'off', 'none'] as const;
export type ExtractionState = (typeof EXTRACTION_STATES)[number];

// Where the value of a field came from (ADR-003 §6 `field_sources`): AI, a rule, the company memory, an import or a
// human. AI does not overwrite a field from `human` or `rule`.
export const FIELD_SOURCES = ['ai', 'rule', 'memory', 'import', 'human'] as const;
export type FieldSourceKind = (typeof FIELD_SOURCES)[number];

// The deterministic checks behind the confidence of a value (ADR-002 §7), never the number of the model.
export const VERIFIED_BY = [
  'sums_match',
  'eik_checksum',
  'vies_valid',
  'known_counterparty',
  'buyer_is_company',
] as const;
export type VerifiedBy = (typeof VERIFIED_BY)[number];

// The role of a member of a workspace (Речник, "Кантора и достъп"). Here since INV-222, so the schemas of the contract
// (GET /me, the members of a workspace) use it.
export const WORKSPACE_MEMBER_ROLES = ['workspace_owner', 'accountant'] as const;
export type WorkspaceMemberRole = (typeof WORKSPACE_MEMBER_ROLES)[number];

// The role of a user in one company (ADR-004 "Роли"): `accountant` works with the company, `company_owner` only views his
// own (after v1). In the contract since INV-88 (the role of a firm on the dashboard); the table company_access keeps it.
export const COMPANY_ACCESS_ROLES = ['accountant', 'company_owner'] as const;
export type CompanyAccessRole = (typeof COMPANY_ACCESS_ROLES)[number];

// The kind of an invitation (ADR-004 "Покани"): to the team (`accountant`, in v1 always with all companies and the
// rights of the one who invites) or as the owner of exactly one company (`company_owner`). In the contract since
// INV-222 (the invitations of a workspace); the table invitations keeps it.
export const INVITATION_ROLES = ['accountant', 'company_owner'] as const;
export type InvitationRole = (typeof INVITATION_ROLES)[number];

// The severity of a finding (ADR-003 §17). An AI finding is never `blocking` or `critical` (ADR-010).
export const FINDING_SEVERITIES = ['blocking', 'critical', 'warning', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

// The life of a finding (ADR-010 "Лог и затваряне"): open, resolved by a person, dismissed with a reason, or closed by
// the check itself when the problem is gone. In the contract since INV-222 (the findings of a company).
export const FINDING_STATUSES = ['open', 'resolved', 'dismissed', 'auto_closed'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

// Where a finding comes from: a deterministic rule or the AI (ADR-010 "AI находките").
export const FINDING_SOURCES = ['rule', 'ai'] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

// The group of a category (ADR-003 §4 `categories.group`).
export const CATEGORY_GROUPS = ['expense', 'income', 'movement'] as const;
export type CategoryGroup = (typeof CATEGORY_GROUPS)[number];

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

// The kinds of a period (ADR-005 §1, ADR-003 §14): the accounting month and the VAT month, locked separately.
export const PERIOD_KINDS = ['accounting', 'vat'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

// The status of a fiscal year (ADR-003 §3): closed after the approved annual statement.
export const FISCAL_YEAR_STATUSES = ['open', 'closed'] as const;
export type FiscalYearStatus = (typeof FISCAL_YEAR_STATUSES)[number];

// The kind of an account for SAF-T (ADR-003 §9, ADR-012 §1 т. 1): active, passive or both („двойна“).
export const CHART_ACCOUNT_TYPES = ['active', 'passive', 'bifunctional'] as const;
export type ChartAccountType = (typeof CHART_ACCOUNT_TYPES)[number];

// What an account is kept by, besides its code (ADR-003 §9 `analytics`).
export const CHART_ANALYTICS = ['counterparty', 'employee', 'vehicle', 'none'] as const;
export type ChartAnalytics = (typeof CHART_ANALYTICS)[number];

// The status of a request to move a company into another workspace (ADR-003 §3 `company_transfers.status`; ADR-004
// S12): one pending request per company, then accepted by a member of the other workspace, declined by him or cancelled
// by a member of the workspace of the company (INV-87).
export const COMPANY_TRANSFER_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export type CompanyTransferStatus = (typeof COMPANY_TRANSFER_STATUSES)[number];
