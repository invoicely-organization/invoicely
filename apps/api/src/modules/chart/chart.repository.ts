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

export async function insertAccounts(tx: CompanyTx, rows: readonly NewAccount[], at: Date): Promise<void> {
  await tx.query(
    `insert into app.chart_accounts (id, created_at, created_by, updated_at, company_id, code, name, parent_id,
       account_type, nap_account_code, analytics)
     select a.id, $8, $9, $8, $10, a.code, a.name, a.parent_id, a.account_type, a.nap_account_code, a.analytics
       from unnest($1::uuid[], $2::text[], $3::text[], $4::uuid[], $5::text[], $6::text[], $7::text[])
         as a (id, code, name, parent_id, account_type, nap_account_code, analytics)`,
    [
      rows.map((a) => a.id),
      rows.map((a) => a.code),
      rows.map((a) => a.name),
      rows.map((a) => a.parentId),
      rows.map((a) => a.accountType),
      rows.map((a) => a.napAccountCode),
      rows.map((a) => a.analytics),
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

// The sub-accounts of one parent are numbered one after another: two at once wait for each other here, until the end
// of the first transaction (INV-92: the sub-accounts of 503 and 504).
export async function lockSubaccounts(tx: CompanyTx, parentCode: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.chart-subaccount:' || $1 || ':' || $2, 0))", [
    tx.companyId,
    parentCode,
  ]);
}

export interface ParentAccount {
  readonly id: string;
  readonly accountType: ChartAccountType;
  readonly napAccountCode: string | null;
  readonly analytics: ChartAnalytics;
}

export async function findByCode(tx: CompanyTx, code: string): Promise<ParentAccount | null> {
  const rows = await tx.query<ParentAccount>(
    `select id::text as id, account_type as "accountType", nap_account_code as "napAccountCode", analytics
       from app.chart_accounts where company_id = $1 and code = $2`,
    [tx.companyId, code],
  );
  return rows[0] ?? null;
}

// The number after the largest "<parent>.<n>" under the parent: 1 for the first.
export async function nextSubaccountNumber(tx: CompanyTx, parentId: string): Promise<number> {
  const rows = await tx.query<{ next: number }>(
    `select coalesce(max(substring(code from '\\.([0-9]+)$')::int), 0) + 1 as next
       from app.chart_accounts where company_id = $1 and parent_id = $2`,
    [tx.companyId, parentId],
  );
  return rows[0]?.next ?? 1;
}

export interface NewSubaccount extends ParentAccount {
  readonly code: string;
  readonly name: string;
  readonly parentId: string;
}

export async function insertSubaccount(tx: CompanyTx, row: NewSubaccount & { readonly newId: string }, at: Date): Promise<void> {
  await tx.query(
    `insert into app.chart_accounts (id, created_at, created_by, updated_at, company_id, code, name, parent_id,
       account_type, nap_account_code, analytics)
     values ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10)`,
    [row.newId, at, tx.userId, tx.companyId, row.code, row.name, row.parentId, row.accountType, row.napAccountCode, row.analytics],
  );
}

export async function renameAccount(tx: CompanyTx, id: string, name: string, at: Date): Promise<void> {
  await tx.query(
    `update app.chart_accounts set name = $3, version = version + 1, updated_at = $4
      where company_id = $1 and id = $2 and name is distinct from $3`,
    [tx.companyId, id, name, at],
  );
}

// Only a sub-account (an account with a parent) is deleted; true when it was there.
export async function deleteSubaccount(tx: CompanyTx, id: string): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    'delete from app.chart_accounts where company_id = $1 and id = $2 and parent_id is not null returning id::text as id',
    [tx.companyId, id],
  );
  return rows.length === 1;
}
