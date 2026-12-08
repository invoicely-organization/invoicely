import { type CallHandler, type ExecutionContext, Inject, Injectable, type NestInterceptor } from '@nestjs/common';
import { from, type Observable, switchMap, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { type CompanyAccessDemand, noCompanyAccess, withCompanyAccessDemand } from './company-access.js';
import { Database } from './database.js';

interface DemandingRequest {
  companyAccessDemand?: CompanyAccessDemand;
}

// The guard of a route under /companies/{companyId} (CompanyAccessGuard of module workspaces) writes down the access
// the request asks for; it does not go to the database (INV-221 т. 7).
export function demandCompanyAccess(request: object, demand: Omit<CompanyAccessDemand, 'checked' | 'refused'>): void {
  (request as DemandingRequest).companyAccessDemand = { ...demand, checked: false, refused: false };
}

// Carries the access a request asks for to its transactions: the handler (its pipes too) runs with it, and the first
// transaction of the user reads the role in itself (Database). A request that ends before any transaction (a wrong
// body, a missing Idempotency-Key, a route without one) has its access read here, so a user without the access gets 403
// whatever else is wrong with the request, and no answer leaves without the access read.
@Injectable()
export class CompanyAccessInterceptor implements NestInterceptor {
  constructor(@Inject(Database) private readonly db: Database) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const demand = context.switchToHttp().getRequest<DemandingRequest>().companyAccessDemand;
    if (demand === undefined) return next.handle();
    const read = async (): Promise<void> => {
      if (demand.refused) throw noCompanyAccess();
      if (!demand.checked) await this.db.assertCompanyAccess(demand);
    };
    return withCompanyAccessDemand(demand, () => next.handle()).pipe(
      switchMap((answer: unknown) => from(read().then(() => answer))),
      catchError((error: unknown) => from(read()).pipe(switchMap(() => throwError(() => error)))),
    );
  }
}
