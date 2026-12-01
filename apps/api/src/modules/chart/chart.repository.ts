import type { ChartAccount, ChartAccountType, ChartAnalytics } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';

// The queries of module chart on its tables chart_templates and chart_accounts (ADR-011), private to the module.

export interface TemplateAccount {
  readonly code: string;
  readonly name: string;
  readonly parentCode: string | null;
  readonly accountType: ChartAccountType;
  readonly napAccountCode: string;
  readonly analytics: ChartAnalytics;
}

// The template in force on `today` ('YYYY-MM-DD'): of every code the version of that day that is not corrected
// (ADR-006 §2, §3), by code.
export async function templateOn(tx: CompanyTx, today: string): Promise<TemplateAccount[]> {
  return tx.query<TemplateAccount>(
    `select code, name, parent_code as "parentCode", account_type as "accountType",
            nap_account_code as "napAccountCode", analytics
       from app.chart_templates
      where superseded_by_id is null and valid_from <= $1::date and (valid_to is null or valid_to >= $1::date)
      order by code`,
    [today],
  );
}

export interface NewAccount extends TemplateAccount {
  readonly id: string;
  readonly parentId: string | null;
}

export async function insertAccounts(tx: CompanyTx, accounts: readonly NewAccount[], at: Date): Promise<void> {
  await tx.query(
    `insert into app.chart_accounts (id, created_at, created_by, updated_at, company_id, code, name, parent_id,
       account_type, nap_account_code, analytics)
     select a.id, $8, $9, $8, $10, a.code, a.name, a.parent_id, a.account_type, a.nap_account_code, a.analytics
       from unnest($1::uuid[], $2::text[], $3::text[], $4::uuid[], $5::text[], $6::text[], $7::text[])
         as a (id, code, name, parent_id, account_type, nap_account_code, analytics)`,
    [
      accounts.map((a) => a.id),
      accounts.map((a) => a.code),
      accounts.map((a) => a.name),
      accounts.map((a) => a.parentId),
      accounts.map((a) => a.accountType),
      accounts.map((a) => a.napAccountCode),
      accounts.map((a) => a.analytics),
      at,
      tx.userId,
      tx.companyId,
    ],
  );
}

export async function listAccounts(tx: CompanyTx): Promise<ChartAccount[]> {
  return tx.query<ChartAccount>(
    `select id::text as id, code, name, parent_id::text as "parentId", account_type as "accountType",
            nap_account_code as "napAccountCode", analytics, is_active as "isActive", is_technical as "isTechnical"
       from app.chart_accounts where company_id = $1 order by code`,
    [tx.companyId],
  );
}
