import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/index.js';
import { noCompanyAccess } from './access-errors.js';
import { WorkspacesService } from './workspaces.service.js';

interface CompanyRequest {
  readonly method: string;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly authUser?: AuthUser;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    if (user === undefined || !UUID_RE.test(companyId)) throw noCompanyAccess();
    const role = await this.workspaces.companyRole(user.id, companyId);
    if (role === null) throw noCompanyAccess();
    if (request.method !== 'GET' && role !== 'accountant') throw noCompanyAccess();
    return true;
  }
}
