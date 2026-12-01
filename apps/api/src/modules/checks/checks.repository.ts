import type { FindingSeverity } from '@invoicely/shared';
import type { FindingSource, FindingStatus } from '@invoicely/db/checks';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';
import type { StoredFinding } from './findings-reconcile.js';

// The queries of module checks on its table findings (ADR-011), private to the module. Every query is in the
// transaction of one company and filters by it; RLS shows a user only the findings of a company he has an access to,
// and a job of the system only those of its company.
type Tx = CompanyTx | SystemCompanyTx;

export interface FindingRow {
  readonly id: string;
  readonly checkCode: string;
  readonly fingerprint: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly period: string | null;
  readonly severity: FindingSeverity;
  readonly source: FindingSource;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly status: FindingStatus;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

// What a check returned, as it is stored (the draft of packages/domain; its severity must be one of packages/shared).
export interface NewFinding {
  readonly checkCode: string;
  readonly fingerprint: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly period: string | null;
  readonly severity: FindingSeverity;
  readonly source: FindingSource;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

const FINDING_COLUMNS = `id::text as id, check_code as "checkCode", fingerprint, entity_type as "entityType",
  entity_id::text as "entityId", period, severity, source, message, details, status, version,
  created_at as "createdAt", updated_at as "updatedAt"`;

// Two runs of the checks of one company and period wait for each other here, until the end of the first transaction,
// so the second one sees what the first one wrote (ADR-010: two parallel runs do not make two findings; the unique key
// of the open findings is the guard in the database).
export async function lockRun(tx: Tx, period: string | null): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.checks:' || $1 || ':' || $2, 0))", [
    tx.companyId,
    period ?? 'company',
  ]);
}

// The stored findings a run reconciles with: those of the checks that ran, for the period of the run, and the
// job.failed finding of this run's own queue and key.
export async function findStored(
  tx: Tx,
  run: { checkCodes: readonly string[]; period: string | null; jobFailed: { checkCode: string; fingerprint: string } },
): Promise<StoredFinding[]> {
  return tx.query<StoredFinding>(
    `select id::text as id, check_code as "checkCode", fingerprint, status
       from app.findings
      where company_id = $1
        and ((check_code = any($2::text[]) and period is not distinct from $3)
          or (check_code = $4 and fingerprint = $5))
      order by created_at, id`,
    [tx.companyId, [...run.checkCodes], run.period, run.jobFailed.checkCode, run.jobFailed.fingerprint],
  );
}

// A new open finding. Two runs that both find no open one cannot both insert: the unique key of the open findings
// refuses the second (ADR-003 §18), its job fails and its next attempt updates the first one's finding.
export async function insertFinding(tx: Tx, finding: NewFinding & { id: string; at: Date; createdBy: string | null }): Promise<void> {
  await tx.query(
    `insert into app.findings (id, created_at, created_by, updated_at, company_id, check_code, fingerprint, entity_type,
       entity_id, period, severity, source, message, details)
     values ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
    [
      finding.id,
      finding.at,
      finding.createdBy,
      tx.companyId,
      finding.checkCode,
      finding.fingerprint,
      finding.entityType,
      finding.entityId,
      finding.period,
      finding.severity,
      finding.source,
      finding.message,
      JSON.stringify(finding.details),
    ],
  );
}

// ADR-010 правило 1: the message, the details and the severity of an open finding as the check gives them now. A
// finding that reads the same is not touched, so its version and the audit do not grow with every run.
export async function refreshOpenFinding(tx: Tx, id: string, finding: NewFinding, at: Date): Promise<void> {
  await tx.query(
    `update app.findings
        set message = $3, details = $4::jsonb, severity = $5, updated_at = $6, version = version + 1
      where company_id = $1 and id = $2 and status = 'open'
        and (message, details, severity) is distinct from ($3, $4::jsonb, $5)`,
    [tx.companyId, id, finding.message, JSON.stringify(finding.details), finding.severity, at],
  );
}

// ADR-010 правило 4: the open findings whose problem is gone.
export async function autoCloseFindings(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
  if (ids.length === 0) return;
  await tx.query(
    `update app.findings set status = 'auto_closed', updated_at = $3, version = version + 1
      where company_id = $1 and id = any($2::uuid[]) and status = 'open'`,
    [tx.companyId, [...ids], at],
  );
}

// The open findings of the company, the newest last.
export async function listOpen(tx: Tx): Promise<FindingRow[]> {
  return tx.query<FindingRow>(
    `select ${FINDING_COLUMNS} from app.findings where company_id = $1 and status = 'open' order by created_at, id`,
    [tx.companyId],
  );
}

export async function findFinding(tx: Tx, id: string): Promise<FindingRow | null> {
  const rows = await tx.query<FindingRow>(`select ${FINDING_COLUMNS} from app.findings where company_id = $1 and id = $2`, [
    tx.companyId,
    id,
  ]);
  return rows[0] ?? null;
}

// Dismisses an open finding with the reason, when its version is still `version` (ADR-002 §8 "Версия"); false when it
// is another version or the finding is not open any more.
export async function dismissFinding(
  tx: CompanyTx,
  dismissal: { id: string; version: number; reason: string; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.findings
        set status = 'dismissed', dismiss_reason = $4, resolved_by = $5, resolved_at = $6, updated_at = $6,
            version = version + 1
      where company_id = $1 and id = $2 and version = $3 and status = 'open'
      returning id::text as id`,
    [tx.companyId, dismissal.id, dismissal.version, dismissal.reason, tx.userId, dismissal.at],
  );
  return rows.length === 1;
}
