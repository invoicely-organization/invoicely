// A check is code that returns findings (ADR-010 "Проверката е код, който връща находки"): a pure function of the data
// of one company and one period. It writes nothing and uses no network; module `checks` of the api stores what it
// returns and reconciles it with the stored findings by the stable key (the code of the check plus `fingerprint`).

// The severity of a finding (ADR-010 "Тежест"): the values of FINDING_SEVERITIES of packages/shared. packages/domain
// has no dependency of its own, so the type is written here; module `checks` of the api stores a draft through the
// type of packages/shared, and a value that is not there does not compile.
export type FindingSeverity = 'blocking' | 'critical' | 'warning' | 'info';

// Where a finding comes from (ADR-003 §17 `findings.source`): a deterministic rule or the AI.
export const FINDING_SOURCES = ['rule', 'ai'] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

// What a check returns for one problem. `fingerprint` holds the ids of the records that make the problem, in order;
// dates, amounts and text are not in it, so a small edit does not change the key (ADR-010 "Стабилният ключ").
export interface FindingDraft<Details = Readonly<Record<string, unknown>>> {
  readonly checkCode: string;
  readonly fingerprint: string;
  readonly severity: FindingSeverity;
  readonly source: FindingSource;
  // The record the finding is about.
  readonly entityType: string;
  readonly entityId: string;
  // 'YYYY-MM', or null for a check on the level of the company.
  readonly period: string | null;
  // The text the accountant reads, in Bulgarian (ADR-003 §17 `findings.message`).
  readonly message: string;
  readonly details: Details;
}

export interface Check<Input, Details = Readonly<Record<string, unknown>>> {
  // "company.missing-invoice-data"
  readonly code: string;
  run(input: Input): FindingDraft<Details>[];
}
