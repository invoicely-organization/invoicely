import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../errors/index.js';

// The access a route under /companies/{companyId} asks for (ADR-002 §3, §5; ADR-004): the guard of the route writes it
// down without going to the database, and the first transaction of the request reads the role in itself and refuses
// the request without it (INV-221 т. 7: one trip to the database, not two). It lives for one request only: the access
// is read at every request and never remembered between two.
export interface CompanyAccessDemand {
  readonly userId: string;
  readonly companyId: string;
  // A change (any method but GET) needs the role `accountant`; a read any role (ADR-004 "Роли").
  readonly write: boolean;
  // The role was read in a transaction of this request and it allows the request.
  checked: boolean;
  // The role was read and it does not allow the request.
  refused: boolean;
}

const requests = new AsyncLocalStorage<CompanyAccessDemand>();

// Runs the work of one request with the access it asks for (CompanyAccessInterceptor).
export function withCompanyAccessDemand<T>(demand: CompanyAccessDemand, work: () => T): T {
  return requests.run(demand, work);
}

// The access the running request asks for and has not read yet; null outside such a request (a job, a route of a
// workspace) and after the role was read.
export function pendingCompanyAccess(): CompanyAccessDemand | null {
  const demand = requests.getStore();
  return demand === undefined || demand.checked ? null : demand;
}

// The answer for a company the user has no access to: the same for a foreign and for a missing one, so the answer does
// not tell whether it exists (ADR-002 §8: 403; ADR-001 §11: "Нямаш достъп до тази фирма").
export function noCompanyAccess(): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази фирма' });
}

// The rules of ADR-004 on the role that was read: no active access, or a change by a `company_owner`, is 403.
export function assertCompanyRole(demand: CompanyAccessDemand, role: string | null): void {
  if (role === null || (demand.write && role !== 'accountant')) {
    demand.refused = true;
    throw noCompanyAccess();
  }
  demand.checked = true;
}

// The active access of a user ($2) to a company ($1): the one query for the role, for the transaction of the work here
// and for `workspacesQueries.companyRole` (RLS shows a user his own accesses).
export const COMPANY_ROLE_SQL =
  'select a.role from app.company_access a where a.company_id = $1::uuid and a.user_id = $2::uuid and a.revoked_at is null';
