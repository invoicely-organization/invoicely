import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AcceptedInvitation,
  type CreatedInvitation,
  ERROR_STATUS,
  type Invitation,
  type Me,
  type Member,
  WORKSPACE_NAME_MAX,
  type Workspace,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { WEB_ORIGIN } from '../../common/config/index.js';
import { Database, isUniqueViolation, uuidV7, type WorkspaceTx } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { type AccessAction, type AccessChanges, ACCESS_TEXTS, decide } from './access-rule.js';
import { noWorkspaceAccess } from './access-errors.js';
import * as repository from './workspaces.repository.js';

// An invitation is valid 7 days.
const INVITATION_VALID_MS = 7 * 24 * 60 * 60 * 1000;

// The texts of the answers that are not decisions of the access rule (access-rule.ts has those).
export const WORKSPACE_TEXTS = {
  notFound: 'Поканата не е намерена',
  repeatedKey: 'Тази покана вече е създадена. Линкът се показва само веднъж; ако го нямаш, отмени поканата и покани пак.',
} as const;

// The answers of the members and the invitations have the form of their schemas of the contract (packages/shared,
// team.ts).
export type MemberView = Member;
export type InvitationView = Invitation;
export type { AcceptedInvitation, CreatedInvitation };

// The accesses a company about to be created gets, once it is written (CompaniesService.create).
export interface NewCompanyAccess {
  grant(at: Date): Promise<void>;
}

// The hash of the token kept in the database: SHA-256, from which the token is not rebuilt.
function tokenHashOf(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function invitationView(row: repository.InvitationRow): InvitationView {
  return { id: row.id, email: row.email, allCompanies: row.allCompanies, expiresAt: row.expiresAt.toISOString() };
}

function unavailable(message: string): AppError {
  return new AppError({ code: 'INVITATION_UNAVAILABLE', status: 409, message });
}

// The answers of GET /me and of a workspace, by their schemas of the contract (packages/shared, workspaces.ts).
export type { Me };
export type WorkspaceView = Workspace;

function view(row: repository.WorkspaceRow): WorkspaceView {
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: { id: row.updatedById, fullName: row.updatedByName ?? '' },
  };
}

// The name the registration gave (user_metadata.full_name), else the email: it is the user's name and the name of his
// new workspace.
function registrationName(user: AuthUser): string {
  const name = user.fullName?.trim() ?? '';
  return name === '' ? user.email : name.slice(0, WORKSPACE_NAME_MAX);
}

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    @Inject(WEB_ORIGIN) private readonly webOrigin: string,
  ) {}

  // GET /me. The first request after the confirmed registration creates, in one transaction, the user and a new
  // workspace with his name, with him as its member with all companies. A user who has a workspace of his own gets his
  // workspaces: a new login, a repeated or a parallel request creates nothing. A user who lost his own workspace (removed
  // from it) gets a new empty one the same way: every user has a workspace of his own (ADR-0002).
  async me(user: AuthUser): Promise<Me> {
    return this.db.withWorkspaceTx({ userId: user.id }, async (tx) => {
      await repository.lockRegistration(tx);
      const at = this.clock.now();
      const row = await this.ensureUser(tx, user, at);
      if (!(await repository.hasOwnWorkspace(tx))) await this.createOwnWorkspace(tx, row.fullName, at);
      const workspaces = await repository.memberWorkspaces(tx);
      return { id: row.id, email: row.email, fullName: row.fullName, workspaces };
    });
  }

  // GET /workspaces/{workspaceId}: only for a member.
  async get(user: AuthUser, workspaceId: string): Promise<WorkspaceView> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      return view(await this.memberWorkspace(tx, workspaceId));
    });
  }

  // Before a company is created in the workspace, in the transaction of its creation: the access rule decides whether
  // the user may (403 otherwise) and which members get an access to it, granted once the company is written.
  async newCompanyAccess(tx: WorkspaceTx, user: AuthUser, workspaceId: string, companyId: string): Promise<NewCompanyAccess> {
    const changes = await this.decideLocked(tx, user, workspaceId, { kind: 'createCompany', companyId });
    return { grant: (at) => this.apply(tx, workspaceId, changes, at) };
  }

  // PATCH /workspaces/{workspaceId}: the new name with the version the user saw, by a member with all companies.
  // Another version is 409 VERSION_CONFLICT with the workspace as it is now, and who changed it when; not a member is
  // 403.
  async rename(
    user: AuthUser,
    workspaceId: string,
    change: { name: string; version: number },
  ): Promise<WorkspaceView> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      await this.decideLocked(tx, user, workspaceId, { kind: 'rename' });
      const renamed = await repository.renameWorkspace(tx, { workspaceId, ...change, at: this.clock.now() });
      const row = await this.memberWorkspace(tx, workspaceId);
      if (!renamed) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: 'Пространството е променено от друг. Твоите промени не са записани.',
          details: { current: view(row) },
        });
      }
      return view(row);
    });
  }

  // Members and invitations. --------------------------------------------------------------------------------------

  // GET /workspaces/{workspaceId}/members: who is in the workspace; the rule says whom the user may remove.
  async members(user: AuthUser, workspaceId: string): Promise<{ items: MemberView[] }> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      const snapshot = await repository.loadSnapshot(tx, workspaceId, user.email, this.clock.now());
      return {
        items: snapshot.members.map((m) => ({
          userId: m.userId,
          fullName: m.fullName,
          email: m.email,
          allCompanies: m.scope === 'all',
          isSelf: m.userId === user.id,
          canRemove: decide(snapshot, { kind: 'removeMember', userId: m.userId }).ok,
        })),
      };
    });
  }

  // POST /workspaces/{workspaceId}/invitations: an invitation with all companies for an email. The token is random;
  // only its hash is kept. A repeated Idempotency-Key makes no second invitation: the link cannot be given again,
  // because the database does not keep the token.
  async invite(user: AuthUser, workspaceId: string, email: string, idempotencyKey: string): Promise<CreatedInvitation> {
    const token = randomBytes(32).toString('base64url');
    try {
      return await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
        await this.memberWorkspace(tx, workspaceId);
        if ((await repository.invitationByIdempotencyKey(tx, idempotencyKey)) !== null) throw repeatedKey();
        const { createInvitation } = await this.decideLocked(tx, user, workspaceId, { kind: 'invite', email });
        if (createInvitation === null) throw new Error('An invitation the access rule allowed has no invitation');
        const at = this.clock.now();
        const id = uuidV7(at.getTime());
        const expiresAt = new Date(at.getTime() + INVITATION_VALID_MS);
        await repository.insertInvitation(tx, {
          id,
          workspaceId,
          email: createInvitation.email,
          allCompanies: createInvitation.allCompanies,
          tokenHash: tokenHashOf(token),
          idempotencyKey,
          expiresAt,
          at,
        });
        return {
          id,
          email: createInvitation.email,
          allCompanies: createInvitation.allCompanies,
          expiresAt: expiresAt.toISOString(),
          link: `${this.webOrigin}/invitations/${token}`,
        };
      });
    } catch (error) {
      // Two requests with one key at the same time: the second waits for the first and then meets its row.
      if (isUniqueViolation(error, 'invitations_created_by_idempotency_key_key')) throw repeatedKey();
      throw error;
    }
  }

  // GET /workspaces/{workspaceId}/invitations: the pending invitations ("чакащите покани").
  async invitations(user: AuthUser, workspaceId: string): Promise<{ items: InvitationView[] }> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      const rows = await repository.pendingInvitations(tx, workspaceId, this.clock.now());
      return { items: rows.map(invitationView) };
    });
  }

  // DELETE /workspaces/{workspaceId}/invitations/{id}: „Отмени“.
  async cancelInvitation(user: AuthUser, workspaceId: string, invitationId: string): Promise<void> {
    await this.changeWorkspace(user, workspaceId, { kind: 'cancelInvitation', invitationId });
  }

  // POST /invitations/{token}/accept. Only with a login of the same email (Supabase Auth gives a token only for a
  // confirmed email). In one transaction: the user, when he is new, with an empty workspace of his own (he keeps the one
  // he has); his membership with the companies of the invitation and an access to each of them; the invitation used.
  async acceptInvitation(user: AuthUser, token: string): Promise<AcceptedInvitation> {
    return this.db.withWorkspaceTx({ userId: user.id }, async (tx) => {
      await repository.lockRegistration(tx);
      const at = this.clock.now();
      const row = await this.ensureUser(tx, user, at);
      const invitation = await repository.invitationByTokenHash(tx, tokenHashOf(token));
      if (invitation === null) throw new AppError({ code: 'NOT_FOUND', status: 404, message: WORKSPACE_TEXTS.notFound });
      const changes = await this.decideLocked(tx, user, invitation.workspaceId, {
        kind: 'accept',
        invitation: { ...invitation, scope: invitation.allCompanies ? 'all' : [] },
      });
      if (changes.createOwnWorkspace) await this.createOwnWorkspace(tx, row.fullName, at);
      await this.apply(tx, invitation.workspaceId, changes, at);
      return { workspaceId: invitation.workspaceId };
    });
  }

  // DELETE /workspaces/{workspaceId}/members/{userId}: removal of another member. The removed member loses every access
  // to the companies of the workspace (revoked_at) from his next request, because the guard reads company_access on
  // every request; the invitations he made and nobody accepted yet are cancelled, so he cannot come back through a link
  // of his own.
  async removeMember(user: AuthUser, workspaceId: string, memberUserId: string): Promise<void> {
    await this.changeWorkspace(user, workspaceId, { kind: 'removeMember', userId: memberUserId });
  }

  // The workspace of a member, or 403: a foreign or missing one.
  private async memberWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<repository.WorkspaceRow> {
    const row = await repository.findWorkspace(tx, workspaceId);
    if (row === null) throw noWorkspaceAccess();
    return row;
  }

  // An action of a member on the workspace: decided by the rule and applied in one transaction.
  private async changeWorkspace(user: AuthUser, workspaceId: string, action: AccessAction): Promise<void> {
    await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      const changes = await this.decideLocked(tx, user, workspaceId, action);
      await this.apply(tx, workspaceId, changes, this.clock.now());
    });
  }

  // The decision of the access rule on the workspace as it is now, its members locked until the end of the
  // transaction, so two changes never decide on the same old snapshot. A refusal is the error of its code.
  private async decideLocked(
    tx: WorkspaceTx,
    user: AuthUser,
    workspaceId: string,
    action: AccessAction,
  ): Promise<AccessChanges> {
    await repository.lockWorkspace(tx, workspaceId);
    const decision = decide(await repository.loadSnapshot(tx, workspaceId, user.email, this.clock.now()), action);
    if (!decision.ok) {
      const { code, message } = decision.refusal;
      throw new AppError({ code, status: ERROR_STATUS[code], message });
    }
    return decision.changes;
  }

  // Writes what the rule decided. The invitee's member row and accesses come before the invitation is used, because
  // RLS lets him write them only while it is open; the accesses go before the member is removed.
  private async apply(tx: WorkspaceTx, workspaceId: string, changes: AccessChanges, at: Date): Promise<void> {
    for (const member of changes.addMembers) {
      await repository.insertMember(tx, { id: uuidV7(at.getTime()), workspaceId, ...member, at });
    }
    for (const access of changes.grant) {
      await repository.insertCompanyAccess(tx, { id: uuidV7(at.getTime()), ...access, at });
    }
    for (const access of changes.revoke) await repository.revokeAccess(tx, { ...access, at });
    if (changes.cancelInvitations.length > 0) {
      await repository.cancelInvitations(tx, { workspaceId, invitationIds: changes.cancelInvitations, at });
    }
    for (const userId of changes.removeMembers) await repository.deleteMember(tx, workspaceId, userId);
    // The invitation is used once: when it was cancelled or accepted while this request ran, nothing of it stays (the
    // error rolls the transaction back).
    if (changes.acceptInvitation !== null && !(await repository.markInvitationAccepted(tx, changes.acceptInvitation, at))) {
      throw unavailable(ACCESS_TEXTS.cancelled);
    }
  }

  // The user of the login, written on his first request.
  private async ensureUser(tx: WorkspaceTx, user: AuthUser, at: Date): Promise<repository.UserRow> {
    const row = await repository.findUser(tx);
    if (row !== null) return row;
    const fullName = registrationName(user);
    await repository.insertUser(tx, { email: user.email, fullName, at });
    return { id: user.id, email: user.email, fullName };
  }

  // A new empty workspace with the user's name, with him as its member with all companies.
  private async createOwnWorkspace(tx: WorkspaceTx, name: string, at: Date): Promise<void> {
    const workspaceId = uuidV7(at.getTime());
    await repository.insertWorkspace(tx, { id: workspaceId, name: name.slice(0, WORKSPACE_NAME_MAX), at });
    await repository.insertMember(tx, { id: uuidV7(at.getTime()), workspaceId, userId: tx.userId, allCompanies: true, at });
  }
}

function repeatedKey(): AppError {
  return new AppError({ code: 'IDEMPOTENCY_KEY_REUSED', status: 409, message: WORKSPACE_TEXTS.repeatedKey });
}
