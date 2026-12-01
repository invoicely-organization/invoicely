import type { CompanyTransferStatus } from '@invoicely/shared';
import type { CompanyTx, WorkspaceTx } from '../../common/db/index.js';

// The queries of module companies on its table company_transfers and on the workspace of a company (INV-87; ADR-011),
// private to the module. The policies of migration 0018 show a request to the members of both workspaces; the names of
// the company and of the old workspace come through app.company_transfer_views(), because the other workspace has no
// access to the company yet.

export interface TransferView {
  readonly id: string;
  readonly companyId: string;
  readonly companyName: string;
  readonly fromWorkspaceId: string;
  readonly fromWorkspaceName: string;
  readonly toWorkspaceId: string;
  readonly toEmail: string;
  readonly status: CompanyTransferStatus;
  readonly requestedAt: Date;
  readonly version: number;
}

// The request after an answer: what the rest of the move needs.
export interface AnsweredTransfer {
  readonly id: string;
  readonly companyId: string;
  readonly fromWorkspaceId: string;
  readonly toWorkspaceId: string;
}

const VIEW_COLUMNS = `v.id::text as id, v.company_id::text as "companyId", v.company_name as "companyName",
  v.from_workspace_id::text as "fromWorkspaceId", v.from_workspace_name as "fromWorkspaceName",
  v.to_workspace_id::text as "toWorkspaceId", v.to_email as "toEmail", v.status, v.requested_at as "requestedAt",
  v.version`;

// The open workspaces where the user with the email is a member, the earliest membership first (К2).
export async function workspacesOfEmail(tx: WorkspaceTx, email: string): Promise<string[]> {
  const rows = await tx.query<{ id: string }>('select w::text as id from app.open_workspace_ids_of_email($1) as w', [email]);
  return rows.map((r) => r.id);
}

export async function hasPending(tx: WorkspaceTx, companyId: string): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    "select exists (select 1 from app.company_transfers where company_id = $1 and status = 'pending') as found",
    [companyId],
  );
  return rows[0]?.found === true;
}

export async function insertTransfer(
  tx: WorkspaceTx,
  transfer: { id: string; companyId: string; fromWorkspaceId: string; toWorkspaceId: string; toEmail: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.company_transfers (id, company_id, from_workspace_id, to_workspace_id, to_email, requested_by,
       requested_at, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $7, $6, $7)`,
    [transfer.id, transfer.companyId, transfer.fromWorkspaceId, transfer.toWorkspaceId, transfer.toEmail, tx.userId, transfer.at],
  );
}

export async function findView(tx: WorkspaceTx | CompanyTx, transferId: string): Promise<TransferView | null> {
  const rows = await tx.query<TransferView>(`select ${VIEW_COLUMNS} from app.company_transfer_views() v where v.id = $1`, [
    transferId,
  ]);
  return rows[0] ?? null;
}

// The requests of a company, the newest first.
export async function listOfCompany(
  tx: CompanyTx,
  status: CompanyTransferStatus | null,
): Promise<TransferView[]> {
  return tx.query<TransferView>(
    `select ${VIEW_COLUMNS} from app.company_transfer_views() v
      where v.company_id = $1 and ($2::text is null or v.status = $2)
      order by v.requested_at desc, v.id desc`,
    [tx.companyId, status],
  );
}

// The requests into a workspace, the oldest first.
export async function listIntoWorkspace(
  tx: WorkspaceTx,
  workspaceId: string,
  status: CompanyTransferStatus | null,
): Promise<TransferView[]> {
  return tx.query<TransferView>(
    `select ${VIEW_COLUMNS} from app.company_transfer_views() v
      where v.to_workspace_id = $1 and ($2::text is null or v.status = $2)
      order by v.requested_at, v.id`,
    [workspaceId, status],
  );
}

// Accepts or declines the pending request into `toWorkspaceId` when its version is still `version`; null when it is
// not pending any more, of another version, or not a request into that workspace. A second answer at the same time
// waits for the lock of the row and then finds it no longer pending (К11).
export async function answer(
  tx: WorkspaceTx,
  change: { id: string; toWorkspaceId: string; version: number; status: 'accepted' | 'declined'; at: Date },
): Promise<AnsweredTransfer | null> {
  const accepted = change.status === 'accepted';
  const rows = await tx.query<AnsweredTransfer>(
    `update app.company_transfers
        set status = $4, accepted_by = $5, accepted_at = $6, updated_by = $7, updated_at = $8, version = version + 1
      where id = $1 and to_workspace_id = $2 and version = $3 and status = 'pending'
      returning id::text as id, company_id::text as "companyId", from_workspace_id::text as "fromWorkspaceId",
                to_workspace_id::text as "toWorkspaceId"`,
    [change.id, change.toWorkspaceId, change.version, change.status, accepted ? tx.userId : null, accepted ? change.at : null, tx.userId, change.at],
  );
  return rows[0] ?? null;
}

// Cancels the pending request of a company when its version is still `version`; null otherwise (as `answer`).
export async function cancel(
  tx: WorkspaceTx,
  change: { id: string; companyId: string; version: number; at: Date },
): Promise<AnsweredTransfer | null> {
  const rows = await tx.query<AnsweredTransfer>(
    `update app.company_transfers
        set status = 'cancelled', updated_by = $4, updated_at = $5, version = version + 1
      where id = $1 and company_id = $2 and version = $3 and status = 'pending'
      returning id::text as id, company_id::text as "companyId", from_workspace_id::text as "fromWorkspaceId",
                to_workspace_id::text as "toWorkspaceId"`,
    [change.id, change.companyId, change.version, tx.userId, change.at],
  );
  return rows[0] ?? null;
}

// The company moves into the workspace (ADR-004 S12 т. 3): its id and its data stay (т. 4). The trigger of migration
// 0018 lets workspace_id change only by an accepted request of the user of the transaction.
export async function moveCompany(tx: CompanyTx, workspaceId: string, at: Date): Promise<void> {
  await tx.query(
    `update app.companies
        set workspace_id = $2, updated_at = $3, updated_by = $4, version = version + 1
      where id = $1`,
    [tx.companyId, workspaceId, at, tx.userId],
  );
}

// The event of the audit for an action on a request (ADR-003 §19; ADR-004 S12 т. 3 "одитът записва преместването";
// INV-87 К13): the request, the company and both workspaces, whoever reads the row changes of the trigger later.
export async function recordEvent(
  tx: WorkspaceTx,
  kind: 'requested' | 'accepted' | 'declined' | 'cancelled',
  transfer: AnsweredTransfer,
): Promise<void> {
  await tx.query("select app.audit_event('company_transfer.' || $1, $2::jsonb)", [
    kind,
    JSON.stringify({
      transferId: transfer.id,
      companyId: transfer.companyId,
      fromWorkspaceId: transfer.fromWorkspaceId,
      toWorkspaceId: transfer.toWorkspaceId,
    }),
  ]);
}
