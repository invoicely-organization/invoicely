import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/index.js';
import { demandCompanyAccess, noCompanyAccess } from '../../common/db/index.js';

interface CompanyRequest {
  readonly method: string;
  readonly params: Readonly<Record<string, string | undefined>>;
  readonly authUser?: AuthUser;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The access guard before every route under /companies/{companyId} (ADR-002 §3, ADR-004 "Достъпът е запис на ниво
// фирма"). A read needs any role; a change (any method but GET) needs `accountant` (`company_owner` only views, ADR-004
// "Роли"). The guard itself does not go to the database (INV-221 т. 7): it says which access the request asks for, and
// the transaction of the work reads the role in itself (Database of common/db) and refuses the request without it,
// before any work. The access is read at every request and is not remembered between requests. An address whose
// companyId is not a UUID is refused here, without the database.
@Injectable()
export class CompanyAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<CompanyRequest>();
    const companyId = request.params['companyId'] ?? '';
    const user = request.authUser;
    if (user === undefined || !UUID_RE.test(companyId)) throw noCompanyAccess();
    demandCompanyAccess(request, { userId: user.id, companyId, write: request.method !== 'GET' });
    return true;
  }
}
