import type { WorkspaceMemberRole } from '@invoicely/shared';
import type { CompanyAccessRole, InvitationRole } from '@invoicely/db/workspaces';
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

// `grantedBy` is the user of the transaction, or the one who invited him when he accepts an invitation.
export async function insertCompanyAccess(
  tx: WorkspaceTx,
  access: { id: string; companyId: string; userId: string; role: CompanyAccessRole; grantedBy?: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.company_access (id, company_id, user_id, role, granted_by, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $6)`,
    [access.id, access.companyId, access.userId, access.role, access.grantedBy ?? tx.userId, access.at, tx.userId],
  );
}

// An accountant access for a member of the workspace a company moves into, granted by the user who accepted the move
// (ADR-004 S12 т. 3; the policy company_access_insert_transfer of migration 0020).
export async function insertTransferAccess(
  tx: WorkspaceTx,
  access: { id: string; companyId: string; userId: string; at: Date },
): Promise<void> {
  await tx.query(
    `insert into app.company_access (id, company_id, user_id, role, granted_by, created_at, created_by, updated_at)
     values ($1, $2, $3, 'accountant', $4, $5, $4, $5)`,
    [access.id, access.companyId, access.userId, tx.userId, access.at],
  );
}

// The users with an active access to a company; RLS shows them only to a user with an access to it.
export async function activeAccessUserIds(tx: WorkspaceTx, companyId: string): Promise<string[]> {
  const rows = await tx.query<{ userId: string }>(
    'select user_id::text as "userId" from app.company_access where company_id = $1 and revoked_at is null',
    [companyId],
  );
  return rows.map((r) => r.userId);
}

// Takes away the accountant accesses to a company that moved into `workspaceId` of everybody who is not a member of
// that workspace: the members of the old one (ADR-004 S12 т. 3). The rows stay with revoked_at; company_owner stays.
export async function revokeAccessOutside(tx: WorkspaceTx, companyId: string, workspaceId: string, at: Date): Promise<void> {
  await tx.query(
    `update app.company_access
        set revoked_at = $3, updated_at = $3, version = version + 1
      where company_id = $1 and role = 'accountant' and revoked_at is null
        and user_id not in (select m.user_id from app.workspace_members m where m.workspace_id = $2)`,
    [companyId, workspaceId, at],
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

// The team (INV-85). ----------------------------------------------------------------------------------------------

// Whether the user is a member of an open workspace, or has an active access to a company (an owner of a company).
export async function hasWorkspaceOrAccess(tx: WorkspaceTx): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
              select 1 from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
               where m.user_id = $1 and w.closed_at is null)
         or exists (select 1 from app.company_access a where a.user_id = $1 and a.revoked_at is null) as found`,
    [tx.userId],
  );
  return rows[0]?.found === true;
}

export interface MemberRow {
  readonly id: string;
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: WorkspaceMemberRole;
}

// The members of the workspace, the creator first, then by the time they joined.
export async function listMembers(tx: WorkspaceTx, workspaceId: string): Promise<MemberRow[]> {
  return tx.query<MemberRow>(
    `select m.id::text as id, m.user_id::text as "userId", u.full_name as "fullName", u.email, m.role
       from app.workspace_members m join app.users u on u.id = m.user_id
      where m.workspace_id = $1
      order by (m.role = 'workspace_owner') desc, m.created_at, m.id`,
    [workspaceId],
  );
}

export async function isMemberEmail(tx: WorkspaceTx, workspaceId: string, email: string): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from app.workspace_members m join app.users u on u.id = m.user_id
        where m.workspace_id = $1 and lower(u.email) = lower($2)) as found`,
    [workspaceId, email],
  );
  return rows[0]?.found === true;
}

export interface InvitationRow {
  readonly id: string;
  readonly email: string;
  readonly role: InvitationRole;
  readonly expiresAt: Date;
}

export async function insertInvitation(
  tx: WorkspaceTx,
  invitation: {
    id: string;
    workspaceId: string;
    email: string;
    role: InvitationRole;
    companyId: string | null;
    tokenHash: string;
    idempotencyKey: string;
    expiresAt: Date;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into app.invitations (id, workspace_id, email, role, all_companies, company_id, token_hash, idempotency_key,
                                  expires_at, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $10)`,
    [
      invitation.id,
      invitation.workspaceId,
      invitation.email,
      invitation.role,
      invitation.role === 'accountant',
      invitation.companyId,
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
    `select id::text as id, email, role, expires_at as "expiresAt"
       from app.invitations where created_by = $1 and idempotency_key = $2`,
    [tx.userId, key],
  );
  return rows[0] ?? null;
}

// The pending invitations of the workspace at `now`: not accepted, not cancelled, not expired; the newest first.
export async function pendingInvitations(tx: WorkspaceTx, workspaceId: string, now: Date): Promise<InvitationRow[]> {
  return tx.query<InvitationRow>(
    `select id::text as id, email, role, expires_at as "expiresAt"
       from app.invitations
      where workspace_id = $1 and accepted_at is null and cancelled_at is null and expires_at > $2
      order by created_at desc, id`,
    [workspaceId, now],
  );
}

// Cancels a pending invitation of the workspace; false when there is none with this id.
export async function cancelInvitation(
  tx: WorkspaceTx,
  change: { workspaceId: string; invitationId: string; at: Date },
): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    `update app.invitations
        set cancelled_at = $3, cancelled_by = $4, updated_at = $3, version = version + 1
      where workspace_id = $1 and id = $2 and accepted_at is null and cancelled_at is null
      returning id::text as id`,
    [change.workspaceId, change.invitationId, change.at, tx.userId],
  );
  return rows.length === 1;
}

export interface TokenInvitationRow {
  readonly id: string;
  readonly workspaceId: string;
  readonly email: string;
  readonly role: InvitationRole;
  readonly companyId: string | null;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly cancelledAt: Date | null;
  readonly workspaceClosedAt: Date | null;
}

// The invitation of the hash of a token, whoever asks (the invitee is not a member yet): app.invitation_by_token_hash.
export async function invitationByTokenHash(tx: WorkspaceTx, tokenHash: string): Promise<TokenInvitationRow | null> {
  const rows = await tx.query<TokenInvitationRow>(
    `select id::text as id, workspace_id::text as "workspaceId", email, role, company_id::text as "companyId",
            created_by::text as "createdBy", expires_at as "expiresAt", accepted_at as "acceptedAt",
            cancelled_at as "cancelledAt", workspace_closed_at as "workspaceClosedAt"
       from app.invitation_by_token_hash($1)`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

// Whether the company is one of the workspace and the user has an active accountant access to it: only then he invites
// its owner (ADR-004 "Роли": "Кани собственик на фирма").
export async function isAccountantOfWorkspaceCompany(
  tx: WorkspaceTx,
  workspaceId: string,
  companyId: string,
): Promise<boolean> {
  const rows = await tx.query<{ found: boolean }>(
    `select exists (
       select 1 from app.company_access a
        where a.company_id = $2 and a.user_id = $3 and a.role = 'accountant' and a.revoked_at is null
          and app.company_workspace_id(a.company_id) = $1) as found`,
    [workspaceId, companyId, tx.userId],
  );
  return rows[0]?.found === true;
}

// The companies of the workspace, for a member of it (app.workspace_company_ids: a new member has no access to them
// yet, so he reads them through the function; ADR-004 "Регистрация и фирми" т. 4).
export async function workspaceCompanyIds(tx: WorkspaceTx, workspaceId: string): Promise<string[]> {
  const rows = await tx.query<{ companyId: string }>(
    'select c::text as "companyId" from app.workspace_company_ids($1) as c order by 1',
    [workspaceId],
  );
  return rows.map((r) => r.companyId);
}

export interface OwnWorkspaceRow {
  readonly id: string;
  readonly otherMembers: number;
  readonly companies: number;
  readonly openInvitations: number;
}

// The other open workspaces of the user, with what makes one not empty (ADR-004 "Регистрация и фирми" т. 5: no
// companies, no other members and no pending invitations at `now`).
export async function otherOwnWorkspaces(tx: WorkspaceTx, exceptWorkspaceId: string, now: Date): Promise<OwnWorkspaceRow[]> {
  return tx.query<OwnWorkspaceRow>(
    `select w.id::text as id,
            (select count(*)::int from app.workspace_members o where o.workspace_id = w.id and o.user_id <> $1)
              as "otherMembers",
            (select count(*)::int from app.workspace_company_ids(w.id)) as companies,
            (select count(*)::int from app.invitations i
              where i.workspace_id = w.id and i.accepted_at is null and i.cancelled_at is null and i.expires_at > $3)
              as "openInvitations"
       from app.workspace_members m join app.workspaces w on w.id = m.workspace_id
      where m.user_id = $1 and w.closed_at is null and w.id <> $2
      order by w.id`,
    [tx.userId, exceptWorkspaceId, now],
  );
}

export async function closeWorkspace(tx: WorkspaceTx, workspaceId: string, at: Date): Promise<void> {
  await tx.query(
    `update app.workspaces
        set closed_at = $2, updated_at = $2, updated_by = $3, version = version + 1
      where id = $1 and closed_at is null`,
    [workspaceId, at, tx.userId],
  );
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

// Takes away every active access of a user to the companies of the workspace (ADR-004: "отнемането попълва
// revoked_at"; the audit keeps who and when).
export async function revokeAccess(tx: WorkspaceTx, workspaceId: string, userId: string, at: Date): Promise<void> {
  await tx.query(
    `update app.company_access
        set revoked_at = $3, updated_at = $3, version = version + 1
      where user_id = $2 and revoked_at is null and company_id in (select app.workspace_company_ids($1))`,
    [workspaceId, userId, at],
  );
}

// Cancels the pending invitations a user made in the workspace: a removed member leaves no open link behind.
export async function cancelInvitationsOf(tx: WorkspaceTx, workspaceId: string, userId: string, at: Date): Promise<void> {
  await tx.query(
    `update app.invitations
        set cancelled_at = $3, cancelled_by = $4, updated_at = $3, version = version + 1
      where workspace_id = $1 and created_by = $2 and accepted_at is null and cancelled_at is null`,
    [workspaceId, userId, at, tx.userId],
  );
}

export async function deleteMember(tx: WorkspaceTx, workspaceId: string, userId: string): Promise<void> {
  await tx.query('delete from app.workspace_members where workspace_id = $1 and user_id = $2', [workspaceId, userId]);
}

// Two requests that change the members of one workspace (a removal, the last member leaving) wait for each other.
export async function lockWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtextextended('app.workspace_members:' || $1, 0))", [workspaceId]);
}
