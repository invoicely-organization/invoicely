import type { WorkspaceTx } from '../../common/db/index.js';
import type { Snapshot, SnapshotInvitation, SnapshotMember } from './access-rule.js';

// The queries of module workspaces on its tables, private to the module (ADR-0004). Every query runs in the transaction
// of withWorkspaceTx, so RLS shows only the user himself and the workspaces he is a member of.

export interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
}

export interface MemberWorkspaceRow {
  readonly id: string;
  readonly name: string;
  readonly own: boolean;
  readonly creatorName: string;
  readonly allCompanies: boolean;
  readonly companyCount: number;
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
// other here, until the end of the first transaction.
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
  member: { id: string; workspaceId: string; userId: string; allCompanies: boolean; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.workspace_members (id, workspace_id, user_id, all_companies, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $5)`,
    [member.id, member.workspaceId, member.userId, member.allCompanies, member.at, tx.userId],
  );
}

// The workspaces of the user: his own first, then those he was invited to, by the time he joined. The creator's name
// is empty when the creator is no longer a member (RLS shows only the members).
export async function memberWorkspaces(tx: WorkspaceTx): Promise<MemberWorkspaceRow[]> {
  return tx.query<MemberWorkspaceRow>(
    `select w.id::text as id, w.name, w.created_by = $1 as own,
            coalesce((select u.full_name from app.users u where u.id = w.created_by), '') as "creatorName",
            m.all_companies as "allCompanies",
            (select count(*)::int from app.company_access a
              where a.user_id = $1 and a.revoked_at is null and app.company_workspace_id(a.company_id) = w.id)
              as "companyCount"
       from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
      where m.user_id = $1
      order by (w.created_by = $1) desc, m.created_at, w.id`,
    [tx.userId],
  );
}

// Whether the user is a member with all companies of a workspace he created: every user has one (ADR-0002).
export async function hasOwnWorkspace(tx: WorkspaceTx): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
        where m.user_id = $1 and w.created_by = $1 and m.all_companies) as found`,
    [tx.userId],
  );
  return rows[0]?.found === true;
}

const WORKSPACE_COLUMNS = `w.id::text as id, w.name, w.version, w.updated_at as "updatedAt",
  coalesce(w.updated_by, w.created_by)::text as "updatedById",
  (select u.full_name from app.users u where u.id = coalesce(w.updated_by, w.created_by)) as "updatedByName"`;

// The workspace, when the user is its member (RLS); null otherwise.
export async function findWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<WorkspaceRow | null> {
  const rows = await tx.query<WorkspaceRow>(`select ${WORKSPACE_COLUMNS} from app.workspaces w where w.id = $1`, [
    workspaceId,
  ]);
  return rows[0] ?? null;
}

// `grantedBy` is the user of the transaction, or the one who invited him when he accepts an invitation.
export async function insertCompanyAccess(
  tx: WorkspaceTx,
  access: { id: string; companyId: string; userId: string; grantedBy: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.company_access (id, company_id, user_id, granted_by, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $5)`,
    [access.id, access.companyId, access.userId, access.grantedBy, access.at, tx.userId],
  );
}

// Renames the workspace when its version is still `version` (every change raises the version by 1); false
// when the version is another one or the workspace is not the user's.
export async function renameWorkspace(
  tx: WorkspaceTx,
  change: { workspaceId: string; name: string; version: number; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.workspaces
        set name = $2, version = version + 1, updated_at = $3, updated_by = $4
      where id = $1 and version = $5
      returning id::text as id`,
    [change.workspaceId, change.name, change.at, tx.userId, change.version],
  );
  return rows.length === 1;
}

// The team. -------------------------------------------------------------------------------------------------------

export interface MemberRow extends SnapshotMember {
  readonly fullName: string;
}

// The members of the workspace by the time they joined, each with his companies: „all“, or the companies of the
// workspace he has an active access to. RLS shows the members only to a member.
export async function listMembers(tx: WorkspaceTx, workspaceId: string): Promise<MemberRow[]> {
  const rows = await tx.query<{ userId: string; fullName: string; email: string; allCompanies: boolean; companyIds: string[] }>(
    `select m.user_id::text as "userId", u.full_name as "fullName", u.email, m.all_companies as "allCompanies",
            array(select a.company_id::text from app.company_access a
                   where a.user_id = m.user_id and a.revoked_at is null
                     and app.company_workspace_id(a.company_id) = m.workspace_id
                   order by a.company_id) as "companyIds"
       from app.workspace_members m join app.users u on u.id = m.user_id
      where m.workspace_id = $1
      order by m.created_at, m.id`,
    [workspaceId],
  );
  return rows.map(({ allCompanies, companyIds, ...m }) => ({ ...m, scope: allCompanies ? 'all' : companyIds }));
}

// The snapshot of the access rule, with the names of the members for the screens.
export interface WorkspaceSnapshot extends Snapshot {
  readonly members: readonly MemberRow[];
}

// The workspace as the access rule needs it, for the user of the transaction with the email of his login. The caller
// locks the members first (lockWorkspace) when it changes them.
export async function loadSnapshot(
  tx: WorkspaceTx,
  workspaceId: string,
  email: string,
  now: Date,
): Promise<WorkspaceSnapshot> {
  const companies = await tx.query<{ companyId: string }>(
    'select c::text as "companyId" from app.workspace_company_ids($1) as c order by 1',
    [workspaceId],
  );
  const invitations = await tx.query<SnapshotInvitation>(
    `select id::text as id, email, created_by::text as "createdBy" from app.invitations
      where workspace_id = $1 and accepted_at is null and cancelled_at is null
      order by created_at, id`,
    [workspaceId],
  );
  return {
    actor: { userId: tx.userId, email, hasOwnWorkspace: await hasOwnWorkspace(tx) },
    members: await listMembers(tx, workspaceId),
    companyIds: companies.map((c) => c.companyId),
    invitations,
    now,
  };
}

export interface InvitationRow {
  readonly id: string;
  readonly email: string;
  readonly allCompanies: boolean;
  readonly expiresAt: Date;
}

export async function insertInvitation(
  tx: WorkspaceTx,
  invitation: {
    id: string;
    workspaceId: string;
    email: string;
    allCompanies: boolean;
    tokenHash: string;
    idempotencyKey: string;
    expiresAt: Date;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into app.invitations (id, workspace_id, email, all_companies, token_hash, idempotency_key, expires_at,
                                  created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $8)`,
    [
      invitation.id,
      invitation.workspaceId,
      invitation.email,
      invitation.allCompanies,
      invitation.tokenHash,
      invitation.idempotencyKey,
      invitation.expiresAt,
      invitation.at,
      tx.userId,
    ],
  );
}

// The invitation the user made with this Idempotency-Key, if any.
export async function invitationByIdempotencyKey(tx: WorkspaceTx, key: string): Promise<InvitationRow | null> {
  const rows = await tx.query<InvitationRow>(
    `select id::text as id, email, all_companies as "allCompanies", expires_at as "expiresAt"
       from app.invitations where created_by = $1 and idempotency_key = $2`,
    [tx.userId, key],
  );
  return rows[0] ?? null;
}

// The pending invitations of the workspace at `now`: not accepted, not cancelled, not expired; the newest first.
export async function pendingInvitations(tx: WorkspaceTx, workspaceId: string, now: Date): Promise<InvitationRow[]> {
  return tx.query<InvitationRow>(
    `select id::text as id, email, all_companies as "allCompanies", expires_at as "expiresAt"
       from app.invitations
      where workspace_id = $1 and accepted_at is null and cancelled_at is null and expires_at > $2
      order by created_at desc, id`,
    [workspaceId, now],
  );
}

// Cancels pending invitations of the workspace.
export async function cancelInvitations(
  tx: WorkspaceTx,
  change: { workspaceId: string; invitationIds: readonly string[]; at: Date },
): Promise<void> {
  await tx.query(
    `update app.invitations
        set cancelled_at = $3, cancelled_by = $4, updated_at = $3, version = version + 1
      where workspace_id = $1 and id = any($2::uuid[]) and accepted_at is null and cancelled_at is null`,
    [change.workspaceId, change.invitationIds, change.at, tx.userId],
  );
}

export interface TokenInvitationRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly email: string;
  readonly allCompanies: boolean;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly cancelledAt: Date | null;
}

// The invitation of the hash of a token, whoever asks (the invitee is not a member yet): app.invitation_by_token_hash.
export async function invitationByTokenHash(tx: WorkspaceTx, tokenHash: string): Promise<TokenInvitationRow | null> {
  const rows = await tx.query<TokenInvitationRow>(
    `select id::text as id, workspace_id::text as "workspaceId", email, all_companies as "allCompanies",
            created_by::text as "createdBy", expires_at as "expiresAt", accepted_at as "acceptedAt",
            cancelled_at as "cancelledAt"
       from app.invitation_by_token_hash($1)`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

// Marks the invitation as accepted by the user; false when it is no longer open (cancelled or accepted meanwhile).
export async function markInvitationAccepted(tx: WorkspaceTx, invitationId: string, at: Date): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.invitations
        set accepted_at = $2, accepted_by = $3, updated_at = $2, version = version + 1
      where id = $1 and accepted_at is null and cancelled_at is null
      returning id::text as id`,
    [invitationId, at, tx.userId],
  );
  return rows.length === 1;
}

// Takes away the active access of a user to a company (the access row stays, with revoked_at set; the audit keeps who
// and when).
export async function revokeAccess(tx: WorkspaceTx, access: { userId: string; companyId: string; at: Date }): Promise<void> {
  await tx.query(
    `update app.company_access
        set revoked_at = $3, updated_at = $3, version = version + 1
      where user_id = $1 and company_id = $2 and revoked_at is null`,
    [access.userId, access.companyId, access.at],
  );
}

export async function deleteMember(tx: WorkspaceTx, workspaceId: string, userId: string): Promise<void> {
  await tx.query('delete from app.workspace_members where workspace_id = $1 and user_id = $2', [workspaceId, userId]);
}

// Two requests that change the members or the accesses of one workspace wait for each other: the access rule decides on
// the snapshot read after this lock.
export async function lockWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.workspace_members:' || $1, 0))", [workspaceId]);
}
