import type { WorkspaceMemberRole } from '@invoicely/shared';
import type { CompanyAccessRole } from '@invoicely/db/workspaces';
import type { WorkspaceTx } from '../../common/db/index.js';

// The queries of module workspaces on its tables (ADR-011), private to the module. Every query runs in the transaction
// of withWorkspaceTx, so RLS shows only the user himself and the workspaces he is a member of.

export interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
}

export interface MemberWorkspaceRow {
  readonly id: string;
  readonly name: string;
  readonly role: WorkspaceMemberRole;
}

export interface WorkspaceRow {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly updatedAt: Date;
  readonly updatedById: string;
  readonly updatedByName: string | null;
}

// Two requests of one user that would both register him (a double click, a retry, two in parallel) wait for each
// other here, until the end of the first transaction (К7).
export async function lockRegistration(tx: WorkspaceTx): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.registration:' || $1, 0))", [tx.userId]);
}

export async function findUser(tx: WorkspaceTx): Promise<UserRow | null> {
  const rows = await tx.query<UserRow>(
    'select id::text as id, email, full_name as "fullName" from app.users where id = $1',
    [tx.userId],
  );
  return rows[0] ?? null;
}

export async function insertUser(tx: WorkspaceTx, user: { email: string; fullName: string; at: Date }): Promise<void> {
  await tx.query(
    `insert into app.users (id, email, full_name, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $1, $4)`,
    [tx.userId, user.email, user.fullName, user.at],
  );
}

export async function insertWorkspace(tx: WorkspaceTx, workspace: { id: string; name: string; at: Date }): Promise<void> {
  await tx.query(
    `insert into app.workspaces (id, name, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $3)`,
    [workspace.id, workspace.name, workspace.at, tx.userId],
  );
}

export async function insertMember(
  tx: WorkspaceTx,
  member: { id: string; workspaceId: string; role: WorkspaceMemberRole; allCompanies: boolean; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.workspace_members (id, workspace_id, user_id, role, all_companies, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $3, $6)`,
    [member.id, member.workspaceId, tx.userId, member.role, member.allCompanies, member.at],
  );
}

// The open workspaces of the user with his role in each (a closed one is not shown; ADR-004).
export async function memberWorkspaces(tx: WorkspaceTx): Promise<MemberWorkspaceRow[]> {
  return tx.query<MemberWorkspaceRow>(
    `select w.id::text as id, w.name, m.role
       from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
      where m.user_id = $1 and w.closed_at is null
      order by m.created_at, w.id`,
    [tx.userId],
  );
}

const WORKSPACE_COLUMNS = `w.id::text as id, w.name, w.version, w.updated_at as "updatedAt",
  coalesce(w.updated_by, w.created_by)::text as "updatedById",
  (select u.full_name from app.users u where u.id = coalesce(w.updated_by, w.created_by)) as "updatedByName"`;

// The workspace, when it is open and the user is its member (RLS); null otherwise.
export async function findWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<WorkspaceRow | null> {
  const rows = await tx.query<WorkspaceRow>(
    `select ${WORKSPACE_COLUMNS} from app.workspaces w where w.id = $1 and w.closed_at is null`,
    [workspaceId],
  );
  return rows[0] ?? null;
}

// The members of the workspace who get an access to a new company: the creator and every member with "всички фирми"
// (ADR-004 "Регистрация и фирми" т. 3; in v1 every member).
export async function membersForNewCompany(tx: WorkspaceTx, workspaceId: string): Promise<string[]> {
  const rows = await tx.query<{ userId: string }>(
    `select user_id::text as "userId" from app.workspace_members
      where workspace_id = $1 and (all_companies or user_id = $2)
      order by user_id`,
    [workspaceId, tx.userId],
  );
  return rows.map((r) => r.userId);
}

export async function insertCompanyAccess(
  tx: WorkspaceTx,
  access: { id: string; companyId: string; userId: string; role: CompanyAccessRole; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.company_access (id, company_id, user_id, role, granted_by, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $5, $6)`,
    [access.id, access.companyId, access.userId, access.role, tx.userId, access.at],
  );
}

// Renames the workspace when its version is still `version` (ADR-003 §1: every change raises the version by 1); false
// when the version is another one or the workspace is not the user's.
export async function renameWorkspace(
  tx: WorkspaceTx,
  change: { workspaceId: string; name: string; version: number; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.workspaces
        set name = $2, version = version + 1, updated_at = $3, updated_by = $4
      where id = $1 and version = $5 and closed_at is null
      returning id::text as id`,
    [change.workspaceId, change.name, change.at, tx.userId, change.version],
  );
  return rows.length === 1;
}
