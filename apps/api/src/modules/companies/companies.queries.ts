import type { WorkspaceReadTx } from '../../common/db/index.js';

// The read-only queries of module companies for other modules (ADR-011): ready objects, not rows of its table.

export interface CompanyListItem {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
}

// The companies of the workspace the user of the transaction has an access to (RLS), by name (ADR-002 §5: the read of
// the dashboard, without app.company_id).
export async function listInWorkspace(tx: WorkspaceReadTx, workspaceId: string): Promise<CompanyListItem[]> {
  return tx.query<CompanyListItem>(
    'select id::text as id, name, eik from app.companies where workspace_id = $1 order by name, id',
    [workspaceId],
  );
}
