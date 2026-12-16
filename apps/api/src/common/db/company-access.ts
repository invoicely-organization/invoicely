import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../errors/index.js';

// The access a route under /companies/{companyId} asks for: the guard of the route writes it
// down without going to the database, and the first transaction of the request reads the access in itself and refuses
// the request without it: one trip to the database, not two. It lives for one request only: the access
// is read at every request and never remembered between two.
export interface CompanyAccessDemand {
  readonly userId: string;
  readonly companyId: string;
  // The access was read in a transaction of this request and the user has it.
  checked: boolean;
  // The access was read and the user does not have it.
  refused: boolean;
}

const requests = new AsyncLocalStorage<CompanyAccessDemand>();

// Runs the work of one request with the access it asks for (CompanyAccessInterceptor).
export function withCompanyAccessDemand<T>(demand: CompanyAccessDemand, work: () => T): T {
  return requests.run(demand, work);
}

// The access the running request asks for and has not read yet; null outside such a request (a job, a route of a
// workspace) and after the access was read.
export function pendingCompanyAccess(): CompanyAccessDemand | null {
  const demand = requests.getStore();
  return demand === undefined || demand.checked ? null : demand;
}

// The answer for a company the user has no access to: the same for a foreign and for a missing one, so the answer does
// not tell whether it exists.
export function noCompanyAccess(): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази фирма' });
}

// The access is yes or no (ADR-0002): without an active one, 403; with one, everything in the company.
export function assertCompanyAccess(demand: CompanyAccessDemand, hasAccess: boolean): void {
  if (!hasAccess) {
    demand.refused = true;
    throw noCompanyAccess();
  }
  demand.checked = true;
}

// Whether a user ($2) has an active access to a company ($1): the one query for the access, for the transaction of the
// work here (RLS shows a user his own accesses).
export const COMPANY_ACCESS_SQL =
  'select exists (select 1 from app.company_access a where a.company_id = $1::uuid and a.user_id = $2::uuid and a.revoked_at is null)';
