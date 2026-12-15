import type { CompanyTx, WorkspaceReadTx, WorkspaceTx } from '../../common/db/index.js';

// The read-only queries of module workspaces for other modules (ADR-0004): ready objects, not rows of its tables.

// The ids of the companies the user of the transaction has an active access to.
export async function accessibleCompanyIds(tx: WorkspaceReadTx): Promise<ReadonlySet<string>> {
  const rows = await tx.query<{ companyId: string }>(
    `select company_id::text as "companyId" from app.company_access
      where user_id = $1 and revoked_at is null`,
    [tx.userId],
  );
  return new Set(rows.map((r) => r.companyId));
}

// The name of the user who changed a record of the company of the transaction, as the screens show it ("Контрагентът е
// променен от Мария Тестова"): any user with an access, now or before, to the company, also one who left
// the workspace (the function of the initial migration); null for another one.
export async function userName(tx: CompanyTx, userId: string): Promise<string | null> {
  const rows = await tx.query<{ fullName: string | null }>('select app.company_user_name($1) as "fullName"', [userId]);
  return rows[0]?.fullName ?? null;
}

// Whether the user of the transaction is a member of the workspace.
export async function isMember(tx: WorkspaceTx | WorkspaceReadTx, workspaceId: string): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    'select m.id::text as id from app.workspace_members m where m.workspace_id = $1 and m.user_id = $2',
    [workspaceId, tx.userId],
  );
  return rows.length === 1;
}
