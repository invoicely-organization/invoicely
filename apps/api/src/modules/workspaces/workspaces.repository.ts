import type { SystemTx, WorkspaceReadTx, WorkspaceTx } from '../../common/db/index.js';
import type { Scope, Snapshot, SnapshotInvitation, SnapshotMember } from './access-rule.js';

// The queries of module workspaces on its tables, private to the module (ADR-0004). Every query runs in the transaction
// of withWorkspaceTx (or the read of the list of the companies), so RLS shows only what the access rule lets the user
// see: a member with all companies all of his workspace, another member himself, his companies and the people with an
// access to them.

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
export async function hasOwnWorkspace(tx: WorkspaceTx | WorkspaceReadTx): Promise<boolean> {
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

// Members, invitations and accesses. ------------------------------------------------------------------------------

function scopeOf(allCompanies: boolean, companyIds: readonly string[]): Scope {
  return allCompanies ? 'all' : companyIds;
}

// The members of the workspace as RLS shows them, by the time they joined, each with his companies: „all“, or the
// companies of the workspace he has an active access to. A member with all companies sees every member; another one
// sees his own row and, through the accesses of his companies, the people with an access to them (each with those
// companies only).
export async function listMembers(tx: WorkspaceTx | WorkspaceReadTx, workspaceId: string): Promise<SnapshotMember[]> {
  const rows = await tx.query<{ userId: string; fullName: string; email: string; allCompanies: boolean; companyIds: string[] }>(
    `with access as (
       select a.user_id, array_agg(a.company_id::text order by a.company_id) as company_ids
         from app.company_access a
        where a.revoked_at is null and app.company_workspace_id(a.company_id) = $1
        group by a.user_id
     ), people as (
       select m.user_id, m.all_companies, m.created_at, m.id from app.workspace_members m where m.workspace_id = $1
       union all
       select a.user_id, false, null, null from access a
        where not exists (select 1 from app.workspace_members m where m.workspace_id = $1 and m.user_id = a.user_id)
     )
     select p.user_id::text as "userId", u.full_name as "fullName", u.email, p.all_companies as "allCompanies",
            coalesce(a.company_ids, '{}') as "companyIds"
       from people p join app.users u on u.id = p.user_id left join access a on a.user_id = p.user_id
      order by p.created_at nulls last, p.id nulls last, u.full_name, p.user_id`,
    [workspaceId],
  );
  return rows.map(({ allCompanies, companyIds, ...m }) => ({ ...m, scope: scopeOf(allCompanies, companyIds) }));
}

// The workspace as the access rule needs it, for the user of the transaction with the email of his login. The caller
// locks the members first (lockWorkspace) when it changes them. The companies are those of the workspace for a member
// with all companies (none for another one), or, for the acceptance of `invitationId`, those that invitation reaches.
export async function loadSnapshot(
  tx: WorkspaceTx | WorkspaceReadTx,
  workspaceId: string,
  email: string,
  now: Date,
  invitationId?: string,
): Promise<Snapshot> {
  const companies = await tx.query<{ companyId: string }>(
    invitationId === undefined
      ? 'select c::text as "companyId" from app.workspace_company_ids($1) as c order by 1'
      : 'select c::text as "companyId" from app.invitation_company_ids($1) as c order by 1',
    [invitationId ?? workspaceId],
  );
  const invitations = await tx.query<Omit<SnapshotInvitation, 'scope'> & { allCompanies: boolean; companyIds: string[] }>(
    `select id::text as id, email, all_companies as "allCompanies", company_ids::text[] as "companyIds",
            created_by::text as "createdBy", expires_at as "expiresAt"
       from app.invitations
      where workspace_id = $1 and accepted_at is null and cancelled_at is null
      order by created_at desc, id`,
    [workspaceId],
  );
  return {
    actor: { userId: tx.userId, email, hasOwnWorkspace: await hasOwnWorkspace(tx) },
    members: await listMembers(tx, workspaceId),
    companyIds: companies.map((c) => c.companyId),
    invitations: invitations.map(({ allCompanies, companyIds, ...i }) => ({ ...i, scope: scopeOf(allCompanies, companyIds) })),
    now,
  };
}

export async function insertInvitation(
  tx: WorkspaceTx,
  invitation: {
    id: string;
    workspaceId: string;
    email: string;
    scope: Scope;
    tokenHash: string;
    idempotencyKey: string;
    expiresAt: Date;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into app.invitations (id, workspace_id, email, all_companies, company_ids, token_hash, idempotency_key,
                                  expires_at, created_at, created_by, updated_at)
     values ($1, $2, $3, $4, $5::uuid[], $6, $7, $8, $9, $10, $9)`,
    [
      invitation.id,
      invitation.workspaceId,
      invitation.email,
      invitation.scope === 'all',
      invitation.scope === 'all' ? [] : invitation.scope,
      invitation.tokenHash,
      invitation.idempotencyKey,
      invitation.expiresAt,
      invitation.at,
      tx.userId,
    ],
  );
}

// Whether the user made an invitation with this Idempotency-Key.
export async function isInvitationKeyUsed(tx: WorkspaceTx, key: string): Promise<boolean> {
  const rows = await tx.query<{ id: string }>(
    'select id::text as id from app.invitations where created_by = $1 and idempotency_key = $2',
    [tx.userId, key],
  );
  return rows.length > 0;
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
  readonly scope: Scope;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly cancelledAt: Date | null;
}

// The invitation of the hash of a token, whoever asks (the invitee is not a member yet): app.invitation_by_token_hash.
export async function invitationByTokenHash(tx: WorkspaceTx, tokenHash: string): Promise<TokenInvitationRow | null> {
  const rows = await tx.query<Omit<TokenInvitationRow, 'scope'> & { allCompanies: boolean; companyIds: string[] }>(
    `select id::text as id, workspace_id::text as "workspaceId", email, all_companies as "allCompanies",
            company_ids::text[] as "companyIds", created_by::text as "createdBy", expires_at as "expiresAt",
            accepted_at as "acceptedAt", cancelled_at as "cancelledAt"
       from app.invitation_by_token_hash($1)`,
    [tokenHash],
  );
  const row = rows[0];
  if (row === undefined) return null;
  const { allCompanies, companyIds, ...invitation } = row;
  return { ...invitation, scope: scopeOf(allCompanies, companyIds) };
}

export interface InvitationCardRow {
  readonly inviterName: string;
  readonly workspaceName: string;
  readonly email: string;
  readonly allCompanies: boolean;
  readonly companyNames: string[];
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly cancelledAt: Date | null;
}

// The card of the link before the login, without a user: app.invitation_card shows only what the card says.
export async function invitationCard(tx: SystemTx, tokenHash: string): Promise<InvitationCardRow | null> {
  const rows = await tx.query<InvitationCardRow>(
    `select inviter_name as "inviterName", workspace_name as "workspaceName", email, all_companies as "allCompanies",
            company_names as "companyNames", expires_at as "expiresAt", accepted_at as "acceptedAt",
            cancelled_at as "cancelledAt"
       from app.invitation_card($1)`,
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

// Gives a member all companies, or takes them away.
export async function updateMember(
  tx: WorkspaceTx,
  change: { workspaceId: string; userId: string; allCompanies: boolean; at: Date },
): Promise<void> {
  await tx.query(
    `update app.workspace_members
        set all_companies = $3, updated_at = $4, version = version + 1
      where workspace_id = $1 and user_id = $2`,
    [change.workspaceId, change.userId, change.allCompanies, change.at],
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
