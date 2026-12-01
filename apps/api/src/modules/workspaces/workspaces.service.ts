import { Injectable } from '@nestjs/common';
import type { WorkspaceMemberRole } from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database, uuidV7, type WorkspaceTx } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import * as queries from './workspaces.queries.js';
import type { CompanyAccessRole } from './workspaces.queries.js';
import * as repository from './workspaces.repository.js';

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
  ) {}

  // GET /me. The first request after the confirmed registration creates, in one transaction, the user, a new workspace
  // with his name and his membership as workspace_owner with all companies (ADR-004 "Регистрация и фирми" т. 1; ADR-002
  // §5). A user who is already there gets his workspaces: a new login, a repeated or a parallel request creates nothing
  // (К6, К7).
  async me(user: AuthUser): Promise<Me> {
    return this.db.withWorkspaceTx({ userId: user.id }, async (tx) => {
      await repository.lockRegistration(tx);
      let row = await repository.findUser(tx);
      if (row === null) {
        const at = this.clock.now();
        const name = registrationName(user);
        const workspaceId = uuidV7(at.getTime());
        await repository.insertUser(tx, { email: user.email, fullName: name, at });
        await repository.insertWorkspace(tx, { id: workspaceId, name, at });
        await repository.insertMember(tx, {
          id: uuidV7(at.getTime()),
          workspaceId,
          role: 'workspace_owner',
          allCompanies: true,
          at,
        });
        row = { id: user.id, email: user.email, fullName: name };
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

  // The role of the user in one company, for the access guard (ADR-004): null without an active access.
  async companyRole(userId: string, companyId: string): Promise<CompanyAccessRole | null> {
    return this.db.withWorkspaceTx({ userId }, (tx) => queries.companyRole(tx, companyId));
  }

  // 403 when the user of the transaction is not a member of the open workspace (ADR-004: an action on the workspace
  // needs the membership).
  async assertMember(tx: WorkspaceTx, workspaceId: string): Promise<void> {
    if (!(await queries.isMember(tx, workspaceId))) throw forbidden();
  }

  // The accesses to a company just created, in the transaction of its creation (ADR-004 "Регистрация и фирми" т. 3):
  // `accountant` for the creator and every member with "всички фирми" (in v1 every member of the workspace).
  async grantAccessToNewCompany(tx: WorkspaceTx, company: { id: string; workspaceId: string }, at: Date): Promise<void> {
    for (const userId of await repository.membersForNewCompany(tx, company.workspaceId)) {
      await repository.insertCompanyAccess(tx, {
        id: uuidV7(at.getTime()),
        companyId: company.id,
        userId,
        role: 'accountant',
        at,
      });
    }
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
}
