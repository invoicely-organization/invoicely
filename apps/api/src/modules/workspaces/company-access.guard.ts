import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/index.js';
import { AppError } from '../../common/errors/index.js';
import { WorkspacesService } from './workspaces.service.js';

interface CompanyRequest {
  readonly method: string;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly authUser?: AuthUser;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The answer for a company the user has no access to: the same for a foreign and for a missing one, so the answer does
// not tell whether it exists (ADR-002 §8: 403; ADR-001 §11: "Нямаш достъп до тази фирма").
function noAccess(): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази фирма' });
}

// The access guard before every route under /companies/{companyId} (ADR-002 §3, ADR-004 "Достъпът е запис на ниво
// фирма"): it reads the active access of the user to the company at every request. A read needs any role; a change
// (any method but GET) needs `accountant` (`company_owner` only views, ADR-004 "Роли").
@Injectable()
export class CompanyAccessGuard implements CanActivate {
  constructor(private readonly workspaces: WorkspacesService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<CompanyRequest>();
    const companyId = request.params['companyId'] ?? '';
    const user = request.authUser;
    if (user === undefined || !UUID_RE.test(companyId)) throw noAccess();
    const role = await this.workspaces.companyRole(user.id, companyId);
    if (role === null) throw noAccess();
    if (request.method !== 'GET' && role !== 'accountant') throw noAccess();
    return true;
  }
}
