import type { CompanyAccessRole } from '@invoicely/db/workspaces';

export type { CompanyAccessRole };
import type { CompanyTx, WorkspaceReadTx, WorkspaceTx } from '../../common/db/index.js';

// The read-only queries of module workspaces for other modules (ADR-011): ready objects, not rows of its tables.

// The role of the user of the transaction in one company: his active access (ADR-004 "Достъпът е запис на ниво
// фирма"); null without one.
export async function companyRole(tx: WorkspaceTx | CompanyTx, companyId: string): Promise<CompanyAccessRole | null> {
  const rows = await tx.query<{ role: CompanyAccessRole }>(
    'select role from app.company_access where company_id = $1 and user_id = $2 and revoked_at is null',
    [companyId, tx.userId],
  );
  return rows[0]?.role ?? null;
}

// The roles of the user of the transaction in the companies he has an active access to, by company id.
export async function companyRoles(tx: WorkspaceReadTx): Promise<ReadonlyMap<string, CompanyAccessRole>> {
  const rows = await tx.query<{ companyId: string; role: CompanyAccessRole }>(
    `select company_id::text as "companyId", role from app.company_access
      where user_id = $1 and revoked_at is null`,
    [tx.userId],
  );
  return new Map(rows.map((r) => [r.companyId, r.role]));
}

// The name of the user who changed a record of the company of the transaction, as the screens show it ("Контрагентът е
// променен от Мария Тестова", ADR-001 §11): any user with an access, now or before, to the company, also one who left
// the workspace (the function of migration 0024); null for another one.
export async function userName(tx: CompanyTx, userId: string): Promise<string | null> {
  const rows = await tx.query<{ fullName: string | null }>('select app.company_user_name($1) as "fullName"', [userId]);
  return rows[0]?.fullName ?? null;
}

// Whether the user of the transaction is a member of the open workspace.
export async function isMember(tx: WorkspaceTx | WorkspaceReadTx, workspaceId: string): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `select w.id::text as id from app.workspaces w join app.workspace_members m on m.workspace_id = w.id
      where w.id = $1 and m.user_id = $2 and w.closed_at is null`,
    [workspaceId, tx.userId],
  );
  return rows.length === 1;
}
