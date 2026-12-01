import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { InvitationRole, WorkspaceMemberRole } from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database, uuidV7, type WorkspaceTx } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import * as repository from './workspaces.repository.js';

// The injection token of the address of the web, for the link of an invitation (INV-85).
export const WEB_ORIGIN = Symbol('WEB_ORIGIN');

// ADR-003 §3, ADR-004 "Покани": an invitation is valid 7 days.
const INVITATION_VALID_MS = 7 * 24 * 60 * 60 * 1000;

// The texts of INV-85 (К2, К7, К8, К10, К11; "Предложение" in the Agent notes for the expired, cancelled and member
// texts).
export const TEAM_TEXTS = {
  alreadyMember: (email: string) => `${email} вече е в екипа`,
  used: 'Поканата вече е използвана',
  expired: 'Поканата е изтекла. Поискай нова.',
  cancelled: 'Поканата е отменена',
  otherEmail: 'Поканата е за друг имейл',
  notFound: 'Поканата не е намерена',
  hasCompanies: 'В твоята кантора има фирми. Първо ги премести в друга кантора, после отвори поканата пак.',
  otherWorkspace: 'Вече работиш в друга кантора. Във v1 един счетоводител е в една кантора.',
  noCompanyAccess: 'Нямаш достъп до тази фирма',
  creatorNotRemoved: 'Създателят на кантората не може да бъде премахнат',
  lastMember: 'Ти си последният член на кантората и не можеш да я напуснеш.',
  creatorCannotLeave: 'Създателят на кантората не може да я напусне, докато в нея има други членове.',
  memberNotFound: 'Няма такъв член в кантората',
  invitationNotPending: 'Няма такава чакаща покана',
  repeatedKey: 'Тази покана вече е създадена. Линкът се показва само веднъж; ако го нямаш, отмени поканата и покани пак.',
} as const;

export interface MemberView {
  readonly userId: string;
  readonly fullName: string;
  readonly email: string;
  readonly role: WorkspaceMemberRole;
  // "създал кантората" (INV-85 "Какво правим").
  readonly isCreator: boolean;
  // ADR-001 §4: the api says what is allowed; the screen only hides the button (К13).
  readonly canRemove: boolean;
}

export interface InvitationView {
  readonly id: string;
  readonly email: string;
  readonly role: InvitationRole;
  readonly expiresAt: string;
}

export interface CreatedInvitation extends InvitationView {
  // The link with the token; it is given only here, once: the database keeps only the hash (К3).
  readonly link: string;
}

export interface AcceptedInvitation {
  readonly workspaceId: string;
  readonly role: InvitationRole;
}

function unavailable(message: string): AppError {
  return new AppError({ code: 'INVITATION_UNAVAILABLE', status: 409, message });
}

// The hash of the token kept in the database (К3): SHA-256, from which the token is not rebuilt.
function tokenHashOf(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function invitationView(row: repository.InvitationRow): InvitationView {
  return { id: row.id, email: row.email, role: row.role, expiresAt: row.expiresAt.toISOString() };
}

// A unique violation of Postgres on the constraint `name`.
function isUniqueViolation(error: unknown, name: string): boolean {
  if (error === null || typeof error !== 'object') return false;
  return Reflect.get(error, 'code') === '23505' && Reflect.get(error, 'constraint') === name;
}

// The longest name of a workspace (INV-80, the table "Име на кантората": до 200 знака).
export const WORKSPACE_NAME_MAX = 200;

export interface Me {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly workspaces: readonly { readonly id: string; readonly name: string; readonly role: WorkspaceMemberRole }[];
}

export interface WorkspaceView {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly updatedBy: { readonly id: string; readonly fullName: string };
}

// The access answer of a workspace the user is not a member of: the same for a foreign and for a missing one, so the
// answer does not tell whether it exists (ADR-002 §8: 403 "няма достъп").
function forbidden(): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази кантора' });
}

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
// new workspace (INV-80 "Какво правим").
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

  // GET /me. The first request after the confirmed registration creates, in one transaction, the user, a new workspace
  // with his name and his membership as workspace_owner with all companies (ADR-004 "Регистрация и фирми" т. 1; ADR-002
  // §5). A user who is already there gets his workspaces: a new login, a repeated or a parallel request creates nothing
  // (К6, К7). A user who is in no open workspace and has no access to a company (a member who was removed or left)
  // gets a new empty workspace of his own the same way (INV-85 Agent notes, decision of 30.11.2026; ADR-004).
  async me(user: AuthUser): Promise<Me> {
    return this.db.withWorkspaceTx({ userId: user.id }, async (tx) => {
      await repository.lockRegistration(tx);
      let row = await repository.findUser(tx);
      if (row === null || !(await repository.hasWorkspaceOrAccess(tx))) {
        const at = this.clock.now();
        const name = row?.fullName ?? registrationName(user);
        const workspaceId = uuidV7(at.getTime());
        if (row === null) await repository.insertUser(tx, { email: user.email, fullName: name, at });
        await repository.insertWorkspace(tx, { id: workspaceId, name, at });
        await repository.insertMember(tx, {
          id: uuidV7(at.getTime()),
          workspaceId,
          role: 'workspace_owner',
          allCompanies: true,
          at,
        });
        row ??= { id: user.id, email: user.email, fullName: name };
      }
      const workspaces = await repository.memberWorkspaces(tx);
      return { id: row.id, email: row.email, fullName: row.fullName, workspaces };
    });
  }

  // GET /workspaces/{workspaceId}: only for a member (К13).
  async get(user: AuthUser, workspaceId: string): Promise<WorkspaceView> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      const row = await repository.findWorkspace(tx, workspaceId);
      if (row === null) throw forbidden();
      return view(row);
    });
  }

  // PATCH /workspaces/{workspaceId}: the new name with the version the user saw (ADR-002 §8). Another version is 409
  // VERSION_CONFLICT with the workspace as it is now, and who changed it when (К12); not a member is 403 (К13).
  async rename(
    user: AuthUser,
    workspaceId: string,
    change: { name: string; version: number },
  ): Promise<WorkspaceView> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      const renamed = await repository.renameWorkspace(tx, { workspaceId, ...change, at: this.clock.now() });
      const row = await repository.findWorkspace(tx, workspaceId);
      if (row === null) throw forbidden();
      if (!renamed) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: 'Кантората е променена от друг. Твоите промени не са записани.',
          details: { current: view(row) },
        });
      }
      return view(row);
    });
  }

  // The team (INV-85). -------------------------------------------------------------------------------------------

  // The open workspace of a member, or 403: a foreign, missing or closed workspace (ADR-004: a closed one takes no
  // invitations; К9, К17).
  private async memberWorkspace(tx: WorkspaceTx, workspaceId: string): Promise<repository.WorkspaceRow> {
    const row = await repository.findWorkspace(tx, workspaceId);
    if (row === null) throw forbidden();
    return row;
  }

  // GET /workspaces/{workspaceId}/members: "Екип" (К6, К13, К17).
  async members(user: AuthUser, workspaceId: string): Promise<{ items: MemberView[] }> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      const rows = await repository.listMembers(tx, workspaceId);
      return {
        items: rows.map((m) => ({
          userId: m.userId,
          fullName: m.fullName,
          email: m.email,
          role: m.role,
          isCreator: m.role === 'workspace_owner',
          canRemove: m.role !== 'workspace_owner' && m.userId !== user.id,
        })),
      };
    });
  }

  // POST /workspaces/{workspaceId}/invitations: a team invitation (only the email: all companies and the rights of the
  // one who invites, ADR-004) or, through the api only, the owner of one company the inviter has an accountant access
  // to (К15). The token is random; only its hash is kept (К3). A repeated Idempotency-Key makes no second invitation
  // (К1): the link cannot be given again, because the database does not keep the token (К3).
  async invite(
    user: AuthUser,
    workspaceId: string,
    request: { email: string; role: InvitationRole; companyId: string | null },
    idempotencyKey: string,
  ): Promise<CreatedInvitation> {
    const token = randomBytes(32).toString('base64url');
    try {
      return await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
        await this.memberWorkspace(tx, workspaceId);
        if ((await repository.invitationByIdempotencyKey(tx, idempotencyKey)) !== null) throw repeatedKey();
        if (request.role === 'accountant' && (await repository.isMemberEmail(tx, workspaceId, request.email))) {
          throw new AppError({ code: 'ALREADY_MEMBER', status: 409, message: TEAM_TEXTS.alreadyMember(request.email) });
        }
        if (request.role === 'company_owner') {
          const role = request.companyId === null ? null : await repository.ownAccessRole(tx, workspaceId, request.companyId);
          if (role !== 'accountant') {
            throw new AppError({ code: 'FORBIDDEN', status: 403, message: TEAM_TEXTS.noCompanyAccess });
          }
        }
        const at = this.clock.now();
        const id = uuidV7(at.getTime());
        const expiresAt = new Date(at.getTime() + INVITATION_VALID_MS);
        await repository.insertInvitation(tx, {
          id,
          workspaceId,
          email: request.email,
          role: request.role,
          companyId: request.role === 'company_owner' ? request.companyId : null,
          tokenHash: tokenHashOf(token),
          idempotencyKey,
          expiresAt,
          at,
        });
        return {
          id,
          email: request.email,
          role: request.role,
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

  // DELETE /workspaces/{workspaceId}/invitations/{id}: „Отмени“ (К7, К16).
  async cancelInvitation(user: AuthUser, workspaceId: string, invitationId: string): Promise<void> {
    await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      const done = await repository.cancelInvitation(tx, { workspaceId, invitationId, at: this.clock.now() });
      if (!done) throw new AppError({ code: 'NOT_FOUND', status: 404, message: TEAM_TEXTS.invitationNotPending });
    });
  }

  // POST /invitations/{token}/accept. Only with a login of the same email (Supabase Auth gives a token only for a
  // confirmed email). In one transaction (ADR-004 "Покани", "Регистрация и фирми" т. 2 and 5; К4, К5, К9 to К11, К15):
  // the user without a workspace of his own; for the team, an empty own workspace closed, the membership accountant
  // with all companies and an accountant access to each company of the workspace; for the owner of a company only his
  // company_owner access; the invitation used.
  async acceptInvitation(user: AuthUser, token: string): Promise<AcceptedInvitation> {
    return this.db.withWorkspaceTx({ userId: user.id }, async (tx) => {
      await repository.lockRegistration(tx);
      const at = this.clock.now();
      if ((await repository.findUser(tx)) === null) {
        await repository.insertUser(tx, { email: user.email, fullName: registrationName(user), at });
      }
      const invitation = await repository.invitationByTokenHash(tx, tokenHashOf(token));
      if (invitation === null) throw new AppError({ code: 'NOT_FOUND', status: 404, message: TEAM_TEXTS.notFound });
      if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
        throw new AppError({ code: 'FORBIDDEN', status: 403, message: TEAM_TEXTS.otherEmail });
      }
      if (invitation.cancelledAt !== null || invitation.workspaceClosedAt !== null) throw unavailable(TEAM_TEXTS.cancelled);
      if (invitation.acceptedAt !== null) throw unavailable(TEAM_TEXTS.used);
      if (at.getTime() >= invitation.expiresAt.getTime()) throw unavailable(TEAM_TEXTS.expired);

      if (invitation.role === 'company_owner') {
        if (invitation.companyId === null) throw unavailable(TEAM_TEXTS.cancelled);
        await repository.insertAccess(tx, {
          id: uuidV7(at.getTime()),
          workspaceId: invitation.workspaceId,
          companyId: invitation.companyId,
          userId: user.id,
          role: 'company_owner',
          grantedBy: invitation.createdBy,
          at,
        });
        await repository.markInvitationAccepted(tx, invitation.id, at);
        return { workspaceId: invitation.workspaceId, role: invitation.role };
      }

      const mine = await repository.memberWorkspaces(tx);
      if (mine.some((w) => w.id === invitation.workspaceId)) {
        throw new AppError({ code: 'ALREADY_MEMBER', status: 409, message: TEAM_TEXTS.alreadyMember(invitation.email) });
      }
      const own = await repository.otherOwnWorkspaces(tx, invitation.workspaceId, at);
      if (own.some((w) => w.companies > 0)) {
        throw new AppError({ code: 'ALREADY_IN_WORKSPACE', status: 409, message: TEAM_TEXTS.hasCompanies });
      }
      if (own.some((w) => w.otherMembers > 0 || w.openInvitations > 0)) {
        throw new AppError({ code: 'ALREADY_IN_WORKSPACE', status: 409, message: TEAM_TEXTS.otherWorkspace });
      }
      for (const w of own) await repository.closeWorkspace(tx, w.id, at);
      await repository.insertMember(tx, {
        id: uuidV7(at.getTime()),
        workspaceId: invitation.workspaceId,
        role: 'accountant',
        allCompanies: true,
        at,
      });
      for (const companyId of await repository.workspaceCompanyIds(tx, invitation.workspaceId)) {
        await repository.insertAccess(tx, {
          id: uuidV7(at.getTime()),
          workspaceId: invitation.workspaceId,
          companyId,
          userId: user.id,
          role: 'accountant',
          grantedBy: invitation.createdBy,
          at,
        });
      }
      await repository.markInvitationAccepted(tx, invitation.id, at);
      return { workspaceId: invitation.workspaceId, role: invitation.role };
    });
  }

  // DELETE /workspaces/{workspaceId}/members/{userId}: removal of another member or leaving (ADR-004 "Роли"; К12 to
  // К14). Any member removes another, except the creator (403); the last member cannot leave, nor can the creator while
  // there are others (409). The removed member loses every access given through the workspace (revoked_at) from his
  // next request, because the guard reads company_access on every request.
  async removeMember(user: AuthUser, workspaceId: string, memberUserId: string): Promise<void> {
    await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.memberWorkspace(tx, workspaceId);
      await repository.lockWorkspace(tx, workspaceId);
      const members = await repository.listMembers(tx, workspaceId);
      const target = members.find((m) => m.userId === memberUserId);
      if (target === undefined) throw new AppError({ code: 'NOT_FOUND', status: 404, message: TEAM_TEXTS.memberNotFound });
      if (target.userId === user.id) {
        if (members.length === 1) throw new AppError({ code: 'CANNOT_LEAVE', status: 409, message: TEAM_TEXTS.lastMember });
        if (target.role === 'workspace_owner') {
          throw new AppError({ code: 'CANNOT_LEAVE', status: 409, message: TEAM_TEXTS.creatorCannotLeave });
        }
      } else if (target.role === 'workspace_owner') {
        throw new AppError({ code: 'FORBIDDEN', status: 403, message: TEAM_TEXTS.creatorNotRemoved });
      }
      const at = this.clock.now();
      await repository.revokeAccess(tx, workspaceId, memberUserId, at);
      await repository.deleteMember(tx, workspaceId, memberUserId);
    });
  }

  // For module companies, in the transaction that creates a company (ADR-004 "Регистрация и фирми" т. 3): an accountant
  // access to the new company for every member of the workspace with all companies (in v1 every member, so a company
  // added after an invitation is seen at once, К5).
  async grantNewCompanyAccess(tx: WorkspaceTx, companyId: string): Promise<void> {
    const workspaceId = tx.workspaceId;
    if (workspaceId === null) throw new Error('grantNewCompanyAccess needs the transaction of a workspace');
    const at = this.clock.now();
    for (const userId of await repository.allCompaniesMemberIds(tx, workspaceId)) {
      await repository.insertAccess(tx, {
        id: uuidV7(at.getTime()),
        workspaceId,
        companyId,
        userId,
        role: 'accountant',
        grantedBy: tx.userId,
        at,
      });
    }
  }
}

function repeatedKey(): AppError {
  return new AppError({ code: 'IDEMPOTENCY_KEY_REUSED', status: 409, message: TEAM_TEXTS.repeatedKey });
}
