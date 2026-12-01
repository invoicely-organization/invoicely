import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../shared/api';
import { getDashboard } from '../../shared/api/generated';
import type {
  GetDashboard200,
  GetDashboard200CompaniesItemsItem,
  GetDashboard200WeekItem,
  GetDashboardState,
} from '../../shared/api/generated/model';

// GET /api/v1/companies/{companyId} and GET /api/v1/registry/eik/{eik} (ADR-002 §9) are routes of M1, outside the
// registry of packages/shared until they move there (apps/api/src/common/contract M1_ROUTES), so their types are written
// here and they go through apiFetch (ADR-001 §2). The dashboard, GET /api/v1/workspaces/{workspaceId}/dashboard, is the
// route getDashboard of the registry (INV-88), through the generated client.

export interface CompanyFieldsValues {
  readonly name: string;
  readonly vatNumber: string | null;
  readonly vatRegisteredFrom: string | null;
  readonly street: string | null;
  readonly streetNo: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly region: string | null;
  readonly country: string;
  readonly phone: string | null;
  readonly email: string | null;
}

export interface Company extends CompanyFieldsValues {
  readonly id: string;
  readonly workspaceId: string;
  readonly eik: string;
  readonly startDate: string;
  // "Регистрирана на" (INV-83): optional, for a brand new company.
  readonly registeredOn: string | null;
  // The company has records, so its start date does not change (INV-83 К8).
  readonly startDateLocked: boolean;
  // „Има служители“ (INV-86 К6): the deadlines of обр. 1 и обр. 6 and the reminder of Приложение 9 come from it.
  readonly hasEmployees: boolean;
  readonly version: number;
  readonly role: string | null;
  readonly updatedAt: string;
  readonly updatedBy: { readonly id: string; readonly fullName: string };
}

// The dashboard (INV-88; ADR-001 §8): the counts, „Днес“, „Следващите 7 дни“ and a page of the companies with their state
// and next action.
export type Dashboard = GetDashboard200;
export type DashboardCompany = GetDashboard200CompaniesItemsItem;
export type DashboardState = DashboardCompany['state'];
export type DashboardFilter = GetDashboardState;
export type NextAction = NonNullable<DashboardCompany['nextAction']>;
export type UpcomingDeadline = GetDashboard200WeekItem;

export interface DashboardFilters {
  readonly q: string;
  readonly state: DashboardFilter | undefined;
}

export type ViesResult =
  | { readonly status: 'found'; readonly name: string | null; readonly address: string | null }
  | { readonly status: 'not_found' | 'unavailable' };

export interface EikLookup {
  readonly eik: string;
  readonly valid: boolean;
  readonly vatNumber: string | null;
  readonly vies: ViesResult | null;
}

// ADR-001 §4: the key of a company starts with ["company", companyId]; the dashboard is on the level of the workspace.
export const companyKeys = {
  company: (companyId: string) => ['company', companyId] as const,
  dashboard: (workspaceId: string, q: string) => ['workspace', workspaceId, 'dashboard', q] as const,
  dashboardPages: (workspaceId: string, filters: DashboardFilters) =>
    ['workspace', workspaceId, 'dashboard', 'pages', { q: filters.q, state: filters.state ?? null }] as const,
  dashboardAll: (workspaceId: string) => ['workspace', workspaceId, 'dashboard'] as const,
};

export function useCompany(companyId: string) {
  return useQuery({
    queryKey: companyKeys.company(companyId),
    queryFn: () => apiFetch<Company>(`/api/v1/companies/${encodeURIComponent(companyId)}`),
    retry: false,
  });
}

// The dashboard with every firm of the search, all its pages of 100 read one after another into one list (ADR-002 §9:
// "от него търси и превключвателят на фирмата"; INV-90 needs every firm, also past the hundredth). `enabled: false`
// waits until the caller needs the firms, so a closed switcher on „Табло“ does not read every page (К13).
export function useDashboard(workspaceId: string | undefined, q: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: companyKeys.dashboard(workspaceId ?? '', q),
    queryFn: async ({ signal }): Promise<Dashboard> => {
      const first = await getDashboard(workspaceId ?? '', { q }, { signal });
      const items = [...first.companies.items];
      let cursor = first.companies.nextCursor;
      while (cursor !== null) {
        const page = await getDashboard(workspaceId ?? '', { q, cursor }, { signal });
        items.push(...page.companies.items);
        cursor = page.companies.nextCursor;
      }
      return { ...first, companies: { items, nextCursor: null } };
    },
    enabled: workspaceId !== undefined && enabled,
    placeholderData: keepPreviousData,
  });
}

// The dashboard follows the server while it is open (INV-88 К14; ADR-001 §8): every 60 s, and at once when the tab is
// shown again, whatever the age of the data. TanStack Query does not ask while the tab is hidden. An answer younger than
// 10 s is not asked again when "/" mounts it a second time (the choice of the first screen and the dashboard read the
// same first page: one request, ADR-001 §8); a change of the user (a new firm) invalidates it at once.
const DASHBOARD_REFRESH_MS = 60_000;
const DASHBOARD_FRESH_MS = 10_000;

// „Табло“ (INV-88): the dashboard by the filters of the list, page after page (ADR-001 §15: pages of 100, the next one
// near the end of the list). The first page carries the counts, „Днес“ and the days; the next ones only add companies.
export function useDashboardPages(workspaceId: string | undefined, filters: DashboardFilters) {
  return useInfiniteQuery({
    queryKey: companyKeys.dashboardPages(workspaceId ?? '', filters),
    queryFn: ({ signal, pageParam }) =>
      getDashboard(
        workspaceId ?? '',
        { ...(filters.q === '' ? {} : { q: filters.q }), ...(filters.state === undefined ? {} : { state: filters.state }), ...(pageParam === null ? {} : { cursor: pageParam }) },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.companies.nextCursor,
    enabled: workspaceId !== undefined,
    placeholderData: keepPreviousData,
    staleTime: DASHBOARD_FRESH_MS,
    refetchInterval: DASHBOARD_REFRESH_MS,
    refetchOnWindowFocus: 'always',
  });
}

// The check digit and the data of VIES for an ЕИК (INV-82 К1–К4); the api waits for VIES at most 5 seconds.
export function lookupEik(eik: string): Promise<EikLookup> {
  return apiFetch<EikLookup>(`/api/v1/registry/eik/${encodeURIComponent(eik)}`);
}
