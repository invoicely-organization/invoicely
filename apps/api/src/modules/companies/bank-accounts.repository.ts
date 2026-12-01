import type { Currency } from '@invoicely/shared';
import type { CompanyTx } from '../../common/db/index.js';

// The queries of module companies on its table bank_accounts (INV-92; ADR-003 §3; ADR-011), private to the module. RLS
// shows the rows of the company of the transaction only, and only to a user with an access to it.

export interface BankAccountRow {
  readonly id: string;
  readonly iban: string;
  readonly bankCode: string | null;
  readonly bankName: string;
  readonly currency: Currency;
  readonly isDefault: boolean;
  readonly chartAccountId: string;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly updatedById: string;
  readonly updatedByName: string | null;
}

const COLUMNS = `b.id::text as id, b.iban, b.bank_code as "bankCode", b.bank_name as "bankName", b.currency,
  b.is_default as "isDefault", b.chart_account_id::text as "chartAccountId", b.version, b.created_at as "createdAt",
  b.updated_at as "updatedAt", coalesce(b.updated_by, b.created_by)::text as "updatedById",
  (select u.full_name from app.users u where u.id = coalesce(b.updated_by, b.created_by)) as "updatedByName"`;

// The audit of the rows of this transaction carries the workspace of the company (ADR-003 §19: `workspace_id` of
// audit_log; INV-92 К16), as the creation of a company does through its WorkspaceTx.
export async function enterWorkspaceOfCompany(tx: CompanyTx): Promise<void> {
  await tx.query(
    "select set_config('app.workspace_id', c.workspace_id::text, true) from app.companies c where c.id = $1",
    [tx.companyId],
  );
}

// Every change of the bank accounts of one company waits here for the one before it, until the end of its transaction:
// of two "по подразбиране" at once the second sees the first (К6), and two first accounts are not both the default.
export async function lockBankAccounts(tx: CompanyTx): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.bank-account:' || $1, 0))", [tx.companyId]);
}

// The oldest first (К10: the oldest becomes the default).
export async function listBankAccounts(tx: CompanyTx): Promise<BankAccountRow[]> {
  return tx.query<BankAccountRow>(
    `select ${COLUMNS} from app.bank_accounts b where b.company_id = $1 order by b.created_at, b.id`,
    [tx.companyId],
  );
}

export async function findBankAccount(tx: CompanyTx, id: string): Promise<BankAccountRow | null> {
  const rows = await tx.query<BankAccountRow>(
    `select ${COLUMNS} from app.bank_accounts b where b.company_id = $1 and b.id = $2`,
    [tx.companyId, id],
  );
  return rows[0] ?? null;
}

export async function findIdByIban(tx: CompanyTx, iban: string): Promise<string | null> {
  const rows = await tx.query<{ id: string }>(
    'select id::text as id from app.bank_accounts where company_id = $1 and iban = $2',
    [tx.companyId, iban],
  );
  return rows[0]?.id ?? null;
}

export async function hasBankAccounts(tx: CompanyTx): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    'select exists (select 1 from app.bank_accounts where company_id = $1) as found',
    [tx.companyId],
  );
  return rows[0]?.found === true;
}

export interface NewBankAccountRow {
  readonly id: string;
  readonly iban: string;
  readonly bankCode: string | null;
  readonly bankName: string;
  readonly currency: Currency;
  readonly chartAccountId: string;
  readonly isDefault: boolean;
  readonly at: Date;
}

export async function insertBankAccount(tx: CompanyTx, row: NewBankAccountRow): Promise<void> {
  await tx.query(
    `insert into app.bank_accounts (id, created_at, created_by, updated_at, company_id, iban, currency, chart_account_id,
       bank_code, bank_name, is_default)
     values ($1, $2, $3, $2, $4, $5, $6, $7, $8, $9, $10)`,
    [row.id, row.at, tx.userId, tx.companyId, row.iban, row.currency, row.chartAccountId, row.bankCode, row.bankName, row.isDefault],
  );
}

// The default of the company moves away from every other account (ADR-003 §1: every change raises the version by 1).
export async function clearDefaultExcept(tx: CompanyTx, id: string, at: Date): Promise<void> {
  await tx.query(
    `update app.bank_accounts set is_default = false, version = version + 1, updated_at = $3, updated_by = $4
      where company_id = $1 and id <> $2 and is_default`,
    [tx.companyId, id, at, tx.userId],
  );
}

// Sets the given fields when the version is still `version`; false when it is another one.
export async function updateBankAccount(
  tx: CompanyTx,
  change: { id: string; version: number; bankName?: string; isDefault?: true; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.bank_accounts
        set bank_name = coalesce($3, bank_name), is_default = is_default or $4, version = version + 1,
            updated_at = $5, updated_by = $6
      where company_id = $1 and id = $2 and version = $7
      returning id::text as id`,
    [tx.companyId, change.id, change.bankName ?? null, change.isDefault === true, change.at, tx.userId, change.version],
  );
  return rows.length === 1;
}

export async function deleteBankAccount(tx: CompanyTx, id: string): Promise<void> {
  await tx.query('delete from app.bank_accounts where company_id = $1 and id = $2', [tx.companyId, id]);
}

// After the removal of the default: the oldest of the others becomes it (К10), when there is one.
export async function makeOldestDefault(tx: CompanyTx, at: Date): Promise<void> {
  await tx.query(
    `update app.bank_accounts set is_default = true, version = version + 1, updated_at = $2, updated_by = $3
      where id = (select id from app.bank_accounts where company_id = $1 order by created_at, id limit 1)
        and not exists (select 1 from app.bank_accounts where company_id = $1 and is_default)`,
    [tx.companyId, at, tx.userId],
  );
}
