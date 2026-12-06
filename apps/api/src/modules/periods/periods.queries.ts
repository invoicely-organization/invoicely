import type { DeadlineRuleVersion } from '@invoicely/domain/calendar';
import type { CompanyTx, SystemCompanyTx, WorkspaceReadTx } from '../../common/db/index.js';

// The read-only queries of module periods for other modules (ADR-011): ready objects, not rows of its tables. The
// reference tables deadline_rules and holidays are read by every role (ADR-006; migration 0003), the dashboard's read
// too (INV-88); the months are of the company of the transaction.

// Every version of every deadline rule (ADR-006 §2), for companyDeadlines of packages/domain: the version is chosen by
// the month of the obligation (ADR-006 §3).
export async function deadlineRules(tx: CompanyTx | SystemCompanyTx | WorkspaceReadTx): Promise<DeadlineRuleVersion[]> {
  return tx.query<DeadlineRuleVersion>(
    `select id::text as id, code, formula, valid_from::text as "validFrom", valid_to::text as "validTo"
       from app.deadline_rules where superseded_by_id is null order by code, valid_from`,
  );
}

// The official non-working days ('YYYY-MM-DD'; КТ чл. 154), the versions in force.
export async function holidays(tx: CompanyTx | SystemCompanyTx | WorkspaceReadTx): Promise<string[]> {
  const rows = await tx.query<{ date: string }>(
    'select date::text as date from app.holidays where superseded_by_id is null and valid_to is null order by date',
  );
  return rows.map((r) => r.date);
}

// The open months of the company ('YYYY-MM'): a month with a kind that is not locked (ADR-005 §1). The checks run for
// them (ADR-002 §6: "проверките за отворените ѝ периоди").
export async function openPeriods(tx: CompanyTx | SystemCompanyTx): Promise<string[]> {
  const rows = await tx.query<{ period: string }>(
    'select distinct period from app.periods where company_id = $1 and locked_at is null order by period',
    [tx.companyId],
  );
  return rows.map((r) => r.period);
}
