import { Injectable } from '@nestjs/common';
import {
  type CompanyTransfer,
  type CompanyTransferStatus,
  TRANSFER_EMAIL_CODES,
  TRANSFER_MESSAGES,
  VALIDATION_FAILED_MESSAGE,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database, uuidV7, type WorkspaceTx } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { operationsQueries } from '../../common/jobs/index.js';
import { noCompanyAccess, WorkspacesService } from '../workspaces/index.js';
import * as companies from './companies.repository.js';
import * as repository from './company-transfers.repository.js';

// The move of a company into another workspace (INV-87; ADR-004 S12; ADR-002 §5 "WorkspaceTx: ... преместване на
// фирма", §8, §9). A member of the workspace of the company asks by the email of a member of the other workspace; a
// member of that workspace accepts or declines; a member of the first one may cancel while it is pending (ADR-004 "Роли":
// every member, the role is not checked). Every action is an event of the audit with the company and both workspaces
// (К13), next to the row changes of the trigger.

function view(row: repository.TransferView): CompanyTransfer {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.companyName,
    fromWorkspaceName: row.fromWorkspaceName,
    toEmail: row.toEmail,
    status: row.status,
    requestedAt: row.requestedAt.toISOString(),
    version: row.version,
  };
}

// К2: the email names nobody in another workspace, or a member of this one: 400 with the field (ADR-002 §8).
function emailError(code: keyof typeof TRANSFER_EMAIL_CODES): AppError {
  return new AppError({
    code: 'VALIDATION_FAILED',
    status: 400,
    message: VALIDATION_FAILED_MESSAGE,
    details: { fields: [{ path: 'email', code: TRANSFER_EMAIL_CODES[code], message: TRANSFER_MESSAGES[code] }] },
  });
}

function conflict(code: 'TRANSFER_ALREADY_PENDING' | 'TRANSFER_NOT_PENDING' | 'COMPANY_HAS_RUNNING_JOBS' | 'EIK_ALREADY_IN_WORKSPACE'): AppError {
  const message = {
    TRANSFER_ALREADY_PENDING: TRANSFER_MESSAGES.alreadyPending,
    TRANSFER_NOT_PENDING: TRANSFER_MESSAGES.notPending,
    COMPANY_HAS_RUNNING_JOBS: TRANSFER_MESSAGES.runningJobs,
    EIK_ALREADY_IN_WORKSPACE: TRANSFER_MESSAGES.eikInWorkspace,
  }[code];
  return new AppError({ code, status: 409, message });
}

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: TRANSFER_MESSAGES.notFound });
}

// A unique violation of Postgres on the constraint `name`.
function isUniqueViolation(error: unknown, name: string): boolean {
  if (error === null || typeof error !== 'object') return false;
  return Reflect.get(error, 'code') === '23505' && Reflect.get(error, 'constraint') === name;
}

// Two requests at the same time, or a company with the ЕИК made in the other workspace meanwhile: the constraint of the
// database is the last word (К3, К12), in the format of the contract.
function rethrowConflicts(error: unknown): never {
  if (isUniqueViolation(error, 'company_transfers_company_id_pending_key')) throw conflict('TRANSFER_ALREADY_PENDING');
  if (isUniqueViolation(error, 'companies_workspace_id_eik_key')) throw conflict('EIK_ALREADY_IN_WORKSPACE');
  if (error instanceof Error) throw error;
  throw new Error(String(error));
}

@Injectable()
export class CompanyTransfersService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly workspaces: WorkspacesService,
  ) {}

  // The workspace of a company the user has an access to (the guard checked it); its transaction is on that workspace,
  // so the rows of the request and their audit carry it (S-18 step 8).
  private async workspaceOf(user: AuthUser, companyId: string): Promise<string> {
    const row = await this.db.withCompanyTx({ userId: user.id, companyId }, (tx) => companies.findCompany(tx, companyId));
    if (row === null) throw noCompanyAccess();
    return row.workspaceId;
  }

  // POST /companies/{companyId}/transfers (К1–К3, К9): a pending request to the workspace of the member with the email.
  // The same key and body return the first answer.
  async request(user: AuthUser, companyId: string, input: { email: string }, key: string): Promise<unknown> {
    const workspaceId = await this.workspaceOf(user, companyId);
    const at = this.clock.now();
    try {
      return await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
        await this.workspaces.assertMember(tx, workspaceId);
        const action = `POST /companies/${companyId}/transfers`;
        return withIdempotency(tx, { key, action, body: input, companyId, at }, 201, async () => {
          const targets = await repository.workspacesOfEmail(tx, input.email);
          if (targets.includes(workspaceId)) throw emailError('sameWorkspace');
          const toWorkspaceId = targets[0];
          if (toWorkspaceId === undefined) throw emailError('noWorkspace');
          if (await repository.hasPending(tx, companyId)) throw conflict('TRANSFER_ALREADY_PENDING');
          const id = uuidV7(at.getTime());
          await repository.insertTransfer(tx, { id, companyId, fromWorkspaceId: workspaceId, toWorkspaceId, toEmail: input.email, at });
          await repository.recordEvent(tx, 'requested', { id, companyId, fromWorkspaceId: workspaceId, toWorkspaceId });
          return this.found(tx, id);
        });
      });
    } catch (error) {
      rethrowConflicts(error);
    }
  }

  // GET /companies/{companyId}/transfers?status= (К16): the requests of the company, the newest first.
  async listOfCompany(user: AuthUser, companyId: string, status: CompanyTransferStatus | null): Promise<CompanyTransfer[]> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) =>
      (await repository.listOfCompany(tx, status)).map(view),
    );
  }

  // POST /companies/{companyId}/transfers/{transferId}/cancel (К8, К11, К16).
  async cancel(user: AuthUser, companyId: string, transferId: string, version: number, key: string): Promise<unknown> {
    const workspaceId = await this.workspaceOf(user, companyId);
    const at = this.clock.now();
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.workspaces.assertMember(tx, workspaceId);
      const action = `POST /companies/${companyId}/transfers/${transferId}/cancel`;
      return withIdempotency(tx, { key, action, body: { version }, companyId, at }, 200, async () => {
        const done = await repository.cancel(tx, { id: transferId, companyId, version, at });
        if (done === null) return this.refuse(tx, transferId, (t) => t.companyId === companyId);
        await repository.recordEvent(tx, 'cancelled', done);
        return this.found(tx, transferId);
      });
    });
  }

  // GET /workspaces/{workspaceId}/transfers?status= (К4, К17): the requests into the workspace, the oldest first.
  async listIntoWorkspace(user: AuthUser, workspaceId: string, status: CompanyTransferStatus | null): Promise<CompanyTransfer[]> {
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.workspaces.assertMember(tx, workspaceId);
      return (await repository.listIntoWorkspace(tx, workspaceId, status)).map(view);
    });
  }

  // POST /workspaces/{workspaceId}/transfers/{transferId}/accept (К5, К6, К9–К12; ADR-004 S12 т. 3–5). In one
  // transaction: the request is accepted; the members of this workspace get their accesses while the company is still
  // in the old one; no company of this workspace has its ЕИК (К12); it has no operation queued or running (К10); the
  // company moves, with its id and all its data; the members of the old workspace lose their accesses. Any refusal
  // rolls all of it back.
  async accept(user: AuthUser, workspaceId: string, transferId: string, version: number, key: string): Promise<unknown> {
    const at = this.clock.now();
    try {
      return await this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
        await this.workspaces.assertMember(tx, workspaceId);
        const action = `POST /workspaces/${workspaceId}/transfers/${transferId}/accept`;
        return withIdempotency(tx, { key, action, body: { version }, at }, 200, async () => {
          const accepted = await repository.answer(tx, { id: transferId, toWorkspaceId: workspaceId, version, status: 'accepted', at });
          if (accepted === null) return this.refuse(tx, transferId, (t) => t.toWorkspaceId === workspaceId);
          await this.workspaces.grantAccessOnTransfer(tx, accepted.companyId, workspaceId, at);
          const company = await companies.findCompany(tx, accepted.companyId);
          if (company === null) throw noCompanyAccess();
          await companies.lockEik(tx, workspaceId, company.eik);
          if ((await companies.findIdByEik(tx, workspaceId, company.eik)) !== null) throw conflict('EIK_ALREADY_IN_WORKSPACE');
          const companyTx = await tx.enterCompany(accepted.companyId);
          if (await operationsQueries.hasActiveOperation(companyTx)) throw conflict('COMPANY_HAS_RUNNING_JOBS');
          await repository.moveCompany(companyTx, workspaceId, at);
          await this.workspaces.revokeAccessAfterTransfer(tx, accepted.companyId, workspaceId, at);
          await repository.recordEvent(tx, 'accepted', accepted);
          return this.found(tx, transferId);
        });
      });
    } catch (error) {
      rethrowConflicts(error);
    }
  }

  // POST /workspaces/{workspaceId}/transfers/{transferId}/decline (К7, К11): the company stays where it is.
  async decline(user: AuthUser, workspaceId: string, transferId: string, version: number, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.db.withWorkspaceTx({ userId: user.id, workspaceId }, async (tx) => {
      await this.workspaces.assertMember(tx, workspaceId);
      const action = `POST /workspaces/${workspaceId}/transfers/${transferId}/decline`;
      return withIdempotency(tx, { key, action, body: { version }, at }, 200, async () => {
        const declined = await repository.answer(tx, { id: transferId, toWorkspaceId: workspaceId, version, status: 'declined', at });
        if (declined === null) return this.refuse(tx, transferId, (t) => t.toWorkspaceId === workspaceId);
        await repository.recordEvent(tx, 'declined', declined);
        return this.found(tx, transferId);
      });
    });
  }

  private async found(tx: WorkspaceTx, transferId: string): Promise<CompanyTransfer> {
    const row = await repository.findView(tx, transferId);
    if (row === null) throw notFound();
    return view(row);
  }

  // Why an action on a request did not change it: not a request of this company or into this workspace (404), not
  // pending any more (409 TRANSFER_NOT_PENDING, К11), else another version (409 VERSION_CONFLICT with the request as
  // it is now, ADR-002 §8).
  private async refuse(tx: WorkspaceTx, transferId: string, ours: (t: repository.TransferView) => boolean): Promise<never> {
    const row = await repository.findView(tx, transferId);
    if (row === null || !ours(row)) throw notFound();
    if (row.status !== 'pending') throw conflict('TRANSFER_NOT_PENDING');
    throw new AppError({ code: 'VERSION_CONFLICT', status: 409, message: TRANSFER_MESSAGES.changed, details: { current: view(row) } });
  }
}
