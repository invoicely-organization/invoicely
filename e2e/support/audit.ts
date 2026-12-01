// INV-94 К12: the audit rows of one workspace, read from the database of the local stack. A row is the workspace's
// when it carries its workspace_id, or has no workspace and its author is a member of the workspace (a login row of
// app.audit_event has no workspace; INV-76 К16).
import { query } from './db';

export interface AuditRow {
  at: string;
  actorKind: string;
  actorUserId: string | null;
  workspaceId: string | null;
  companyId: string | null;
  tableName: string | null;
  rowId: string | null;
  action: string;
  eventKind: string | null;
  changes: unknown;
}

export async function auditRows(workspaceId: string): Promise<AuditRow[]> {
  return query<AuditRow>(
    `select a.at::text as "at", a.actor_kind as "actorKind", a.actor_user_id::text as "actorUserId",
            a.workspace_id::text as "workspaceId", a.company_id::text as "companyId", a.table_name as "tableName",
            a.row_id::text as "rowId", a.action, a.event_kind as "eventKind", a.changes
       from app.audit_log a
      where a.workspace_id = $1
         or (a.workspace_id is null
             and a.actor_user_id in (select m.user_id from app.workspace_members m where m.workspace_id = $1))
      order by a.at, a.id`,
    [workspaceId],
  );
}
