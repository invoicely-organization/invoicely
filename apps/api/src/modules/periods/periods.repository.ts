import type { FiscalYear, PeriodItem, PeriodKind } from '@invoicely/shared';
import type { CompanyTx, SystemCompanyTx } from '../../common/db/index.js';

// The queries of module periods on its tables periods and fiscal_years (ADR-011), private to the module. Every query
// is of the company of the transaction; RLS shows nothing else.

export interface NewPeriod {
  readonly id: string;
  readonly kind: PeriodKind;
  readonly period: string;
}

// One row for a company, a kind and a month: a row that is already there stays as it is (ADR-005 §1: `INSERT ... ON
// CONFLICT DO NOTHING`), so two writers at once leave one row. A month the system makes (tasks.refresh, INV-86) has no
// user: created_by is then the creator of the company (the column is required); the audit says the system acted.
export async function insertPeriods(tx: CompanyTx | SystemCompanyTx, rows: readonly NewPeriod[], at: Date): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `insert into app.periods (id, created_at, created_by, company_id, kind, period)
     select r.id, $4, coalesce($5::uuid, (select c.created_by from app.companies c where c.id = $6)), $6, r.kind, r.period
       from unnest($1::uuid[], $2::text[], $3::text[]) as r (id, kind, period)
     on conflict (company_id, kind, period) do nothing`,
    [rows.map((r) => r.id), rows.map((r) => r.kind), rows.map((r) => r.period), at, 'userId' in tx ? tx.userId : null, tx.companyId],
  );
}

export async function insertFiscalYear(
  tx: CompanyTx,
  year: { id: string; year: number; startDate: string; endDate: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.fiscal_years (id, created_at, created_by, company_id, year, start_date, end_date)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (company_id, year) do nothing`,
    [year.id, year.at, tx.userId, tx.companyId, year.year, year.startDate, year.endDate],
  );
}

// The months and the fiscal years of the company are removed, to be made again from a new start date (ADR-005 §1).
export async function deleteAll(tx: CompanyTx): Promise<void> {
  await tx.query('delete from app.periods where company_id = $1', [tx.companyId]);
  await tx.query('delete from app.fiscal_years where company_id = $1', [tx.companyId]);
}

export async function listPeriods(tx: CompanyTx): Promise<PeriodItem[]> {
  const rows = await tx.query<{ kind: PeriodKind; period: string; lockedAt: Date | null }>(
    'select kind, period, locked_at as "lockedAt" from app.periods where company_id = $1 order by period, kind',
    [tx.companyId],
  );
  return rows.map((r) => ({ kind: r.kind, period: r.period, lockedAt: r.lockedAt?.toISOString() ?? null }));
}

export async function listFiscalYears(tx: CompanyTx): Promise<FiscalYear[]> {
  return tx.query<FiscalYear>(
    `select year, start_date::text as "startDate", end_date::text as "endDate", status
       from app.fiscal_years where company_id = $1 order by year`,
    [tx.companyId],
  );
}
