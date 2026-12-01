import { Injectable } from '@nestjs/common';
import { type Dashboard, type DashboardCompany, type DashboardQuery, DEADLINE_RULE_CODES, type NextAction, type UpcomingDeadline } from '@invoicely/shared';
import { daysUntil, sofiaDate } from '@invoicely/domain/calendar';
import { compareDashboardCompanies, compareNames } from '@invoicely/domain/tasks';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { Database } from '../../common/db/index.js';
import { companiesQueries } from '../companies/index.js';
import { type CompanyStateView, tasksQueries, type UpcomingGroup } from '../tasks/index.js';
import { noWorkspaceAccess, workspacesQueries } from '../workspaces/index.js';

// „Днес“: up to 10 red and yellow companies (ADR-001 §8). A page of the list: 100 companies (ADR-001 §15).
const TODAY_SIZE = 10;
const PAGE_SIZE = 100;
// „Следващите 7 дни“: today and the 6 days after it; „По-късно“: after them, up to 30 days ahead (INV-88 К19).
const WEEK_DAYS = 7;
const LATER_DAYS = 30;
// The names a row of „Следващите 7 дни“ shows (К17).
const FIRST_NAMES = 3;

// A company before its first refresh has no state yet: it counts as green, without a next action, until tasks.refresh
// (sent with its creation) writes one, within seconds.
const NOT_COUNTED: CompanyStateView = {
  state: 'green',
  nextActionKind: null,
  nextActionPeriod: null,
  nextDueDate: null,
  blockingFindings: 0,
  criticalFindings: 0,
  warningFindings: 0,
  documentsToReview: 0,
};

// К10 (INV-82 К14): a part of the name in any case ("фирма а" finds "Фирма А ЕООД") or a part of the ЕИК.
function matches(company: { readonly companyName: string; readonly eik: string }, q: string): boolean {
  const query = q.trim().toLocaleLowerCase('bg');
  if (query === '') return true;
  return company.companyName.toLocaleLowerCase('bg').includes(query) || company.eik.includes(query);
}

function nextActionOf(s: CompanyStateView, today: string): NextAction | null {
  if (s.nextActionKind === null) return null;
  const deadline = (DEADLINE_RULE_CODES as readonly string[]).includes(s.nextActionKind);
  const dueDate = deadline ? s.nextDueDate : null;
  return {
    kind: s.nextActionKind,
    period: deadline ? s.nextActionPeriod : null,
    dueDate,
    daysLeft: dueDate === null ? null : daysUntil(today, dueDate),
    blockingFindings: s.blockingFindings,
    criticalFindings: s.criticalFindings,
    warningFindings: s.warningFindings,
    documentsToReview: s.documentsToReview,
  };
}

interface Row {
  readonly company: DashboardCompany;
  readonly order: CompanyStateView & { readonly name: string; readonly id: string };
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // GET /workspaces/{workspaceId}/dashboard?q=&state=&cursor= (ADR-002 §5, §9; ADR-001 §8): the only read across
  // companies, through withWorkspaceReadTx; RLS shows only the companies with an access of the user (К11), and only
  // the ones of this workspace are read. Not a member: 403. The counts, „Днес“ and the days are of all of them; the
  // filters are of the list only.
  async get(user: AuthUser, workspaceId: string, query: DashboardQuery): Promise<Dashboard> {
    const now = this.clock.now();
    const today = sofiaDate(now);
    return this.db.withWorkspaceReadTx({ userId: user.id, workspaceId }, async (tx) => {
      if (!(await workspacesQueries.isMember(tx, workspaceId))) {
        throw noWorkspaceAccess();
      }
      const roles = await workspacesQueries.companyRoles(tx);
      const companies = (await companiesQueries.listInWorkspace(tx, workspaceId)).flatMap((c) => {
        const role = roles.get(c.id);
        return role === undefined ? [] : [{ ...c, role }];
      });
      const ids = companies.map((c) => c.id);
      const states = await tasksQueries.companyStates(tx, ids);
      const rows: Row[] = companies
        .map((c) => {
          const s = states.get(c.id) ?? NOT_COUNTED;
          const company: DashboardCompany = {
            companyId: c.id,
            companyName: c.name,
            eik: c.eik,
            role: c.role,
            state: s.state,
            nextAction: nextActionOf(s, today),
          };
          return { company, order: { ...s, name: c.name, id: c.id } };
        })
        // The order of ADR-001 §8; one more key, the id, keeps the pages stable for two companies of one name.
        .sort((a, b) => compareDashboardCompanies(a.order, b.order) || (a.order.id < b.order.id ? -1 : 1));

      const all = rows.map((r) => r.company);
      const count = (state: DashboardCompany['state']) => all.filter((c) => c.state === state).length;
      const filtered = all.filter((c) => {
        if (query.state === 'red_yellow' ? c.state === 'green' : query.state !== undefined && c.state !== query.state) return false;
        return matches(c, query.q ?? '');
      });
      const offset = Number(query.cursor ?? '0');
      const end = offset + PAGE_SIZE;

      // „Днес“ and the days are of the first page; a next page of the list carries only its firms (the screen takes the
      // rest from the first one).
      const first = offset === 0;
      const names = new Map(companies.map((c) => [c.id, c.name]));
      const days = first
        ? (await tasksQueries.upcoming(tx, workspaceId, ids, today, LATER_DAYS)).map((g) => this.upcomingOf(g, names, today))
        : [];

      return {
        asOf: now.toISOString(),
        counts: { red: count('red'), yellow: count('yellow'), green: count('green'), total: all.length },
        today: first ? all.filter((c) => c.state !== 'green').slice(0, TODAY_SIZE) : [],
        week: days.filter((d) => d.daysLeft < WEEK_DAYS),
        later: days.filter((d) => d.daysLeft >= WEEK_DAYS),
        companies: { items: filtered.slice(offset, end), nextCursor: end < filtered.length ? String(end) : null },
      };
    });
  }

  // A row of „Следващите 7 дни“: the count of the companies and the first three by name (К17).
  private upcomingOf(g: UpcomingGroup, names: ReadonlyMap<string, string>, today: string): UpcomingDeadline {
    const companies = g.companyIds
      .map((companyId) => ({ companyId, companyName: names.get(companyId) ?? '' }))
      .sort((a, b) => compareNames(a.companyName, b.companyName) || (a.companyId < b.companyId ? -1 : 1));
    return {
      ruleCode: g.ruleCode,
      reminder: g.reminder,
      period: g.period,
      dueDate: g.dueDate,
      daysLeft: daysUntil(today, g.dueDate),
      movedFrom: g.movedFrom,
      movedBecause: g.movedBecause,
      companyCount: companies.length,
      companies: companies.slice(0, FIRST_NAMES),
    };
  }
}
