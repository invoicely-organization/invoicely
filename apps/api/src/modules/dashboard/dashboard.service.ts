import { Injectable } from '@nestjs/common';
import type { CompanyAccessRole } from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Database } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { companiesQueries } from '../companies/index.js';
import { workspacesQueries } from '../workspaces/index.js';

// One row of the list on "/" (INV-82: the name, the ЕИК and the role, without the state; ADR-001 §8).
export interface DashboardCompany {
  readonly companyId: string;
  readonly companyName: string;
  readonly eik: string;
  readonly role: CompanyAccessRole;
}

export interface Dashboard {
  readonly companies: { readonly items: readonly DashboardCompany[]; readonly nextCursor: string | null };
}

// К14: a part of the name in any case ("фирма а" finds "Фирма А ЕООД") or a part of the ЕИК.
function matches(company: { name: string; eik: string }, q: string): boolean {
  const query = q.trim().toLocaleLowerCase('bg');
  if (query === '') return true;
  return company.name.toLocaleLowerCase('bg').includes(query) || company.eik.includes(query);
}

@Injectable()
export class DashboardService {
  constructor(private readonly db: Database) {}

  // GET /workspaces/{workspaceId}/dashboard?q= (ADR-002 §5, §9): the only read across companies, through
  // withWorkspaceReadTx; RLS shows only the companies with an access of the user (К12). Not a member: 403.
  async get(user: AuthUser, workspaceId: string, q: string): Promise<Dashboard> {
    return this.db.withWorkspaceReadTx({ userId: user.id, workspaceId }, async (tx) => {
      if (!(await workspacesQueries.isMember(tx, workspaceId))) {
        throw new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази кантора' });
      }
      const roles = await workspacesQueries.companyRoles(tx);
      const items = (await companiesQueries.listInWorkspace(tx, workspaceId)).flatMap((c) => {
        const role = roles.get(c.id);
        return role !== undefined && matches(c, q) ? [{ companyId: c.id, companyName: c.name, eik: c.eik, role }] : [];
      });
      return { companies: { items, nextCursor: null } };
    });
  }
}
