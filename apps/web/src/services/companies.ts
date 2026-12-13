import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getCompany, getDashboard, getGetCompanyQueryKey, lookupEik, useGetCompany } from './generated';
import { prefetch, READ_ONCE } from './query-client';
import type {
  GetCompany200,
  GetDashboard200,
  GetDashboard200CompaniesItemsItem,
  GetDashboard200WeekItem,
  GetDashboardState,
  LookupEik200,
} from './generated/model';

// A company and the dashboard (ADR-002 §9) through the generated client (ADR-001 §4): GET /companies/{companyId} (in
// the registry since INV-222) and GET /workspaces/{workspaceId}/dashboard (INV-88). The lookup by ЕИК,
// GET /registry/eik/{eik}, is `findEik` below.
export type Company = GetCompany200;

// The fields of the card a person enters.
export type CompanyFieldsValues = Pick<
  Company,
  'name' | 'vatNumber' | 'vatRegisteredFrom' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email'
>;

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

// The check digit and the data of VIES for an ЕИК (INV-82 К1–К4), as the contract answers.
export type EikLookup = LookupEik200;

// ADR-001 §4: the key of a company starts with ["company", companyId]; the dashboard is on the level of the workspace.
export const companyKeys = {
  company: (companyId: string) => getGetCompanyQueryKey(companyId),
  dashboard: (workspaceId: string, q: string) => ['workspace', workspaceId, 'dashboard', q] as const,
  dashboardPages: (workspaceId: string, filters: DashboardFilters) =>
    ['workspace', workspaceId, 'dashboard', 'pages', { q: filters.q, state: filters.state ?? null }] as const,
  dashboardAll: (workspaceId: string) => ['workspace', workspaceId, 'dashboard'] as const,
};

// A failed load is shown at once (ADR-001 §13); the user repeats it, not the cache. The company is read once (ADR-001
// §4): a save of its card writes the answer into the cache, and a write that changes it marks it stale.
export function useCompany(companyId: string) {
  return useGetCompany(companyId, { query: { retry: false, staleTime: READ_ONCE } });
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

export function prefetchCompany(companyId: string): void {
  prefetch(companyKeys.company(companyId), (signal) => getCompany(companyId, { signal }), READ_ONCE);
}

/** What the lookup gave for an ЕИК with a right check digit: the VAT number and what VIES knows. */
export interface EikFound {
  readonly eik: string;
  readonly vatNumber: string | null;
  readonly vies: { readonly status: 'found'; readonly name: string | null; readonly address: string | null } | { readonly status: 'not_found' | 'unavailable' };
}

// An api that does not answer is the same for the user as a VIES that does not: the data is typed by hand (INV-82 К4).
export function foundOf(eik: string, answer: EikLookup | null): EikFound {
  return { eik, vatNumber: answer?.vatNumber ?? null, vies: answer?.vies ?? { status: 'unavailable' } };
}

// GET /registry/eik/{eik} for an ЕИК with a right check digit (VIES, at most 5 s): what VIES knows of it, or null when
// VIES calls the ЕИК not valid.
export async function findEik(eik: string, signal?: AbortSignal): Promise<EikFound | null> {
  // An api that does not answer is the same for the user as a VIES that does not (`foundOf`): typed by hand.
  const answer = await lookupEik(eik, signal === undefined ? {} : { signal }).catch(() => null);
  return answer !== null && !answer.valid ? null : foundOf(eik, answer);
}

/** The company VIES knows by the ЕИК: its name and its address as VIES gives it. */
export interface ViesCompany {
  readonly name: string;
  readonly address: string | null;
}

// The company of the answer; null when VIES has no name for the ЕИК (no data, or no answer).
export function viesCompanyOf(found: EikFound): ViesCompany | null {
  return found.vies.status === 'found' && found.vies.name !== null ? { name: found.vies.name, address: found.vies.address } : null;
}

/** The address fields of a counterparty that VIES fills in. */
export interface AddressParts {
  readonly street: string;
  readonly streetNumber: string;
  readonly city: string;
  readonly postalCode: string;
}

// What VIES says when it has no address.
const NO_ADDRESS = '---';
// The end of the line VIES gives for a Bulgarian company: „обл.БУРГАС, гр.БУРГАС 8000“ (the region, the town or the
// village, the postal code of 4 digits). A town is written without its „гр.“, a village keeps its „с.“.
const PLACE = /^(?<address>.*?)\s*(?:обл\.[^,]*,\s*)?(?:гр\.\s*(?<town>.+?)|(?<village>с\.\s*.+?))\s+(?<postalCode>\d{4})$/u;

// The one line of the address VIES gives for a Bulgarian company, split into the fields of a counterparty (INV-227
// К13): „Марагидик  №19 ет.2 ап.офис 1 обл.БУРГАС, гр.БУРГАС 8000“ is the street before „№“, the number after it up to
// „обл.“, the town and the postal code; the region does not go in. The text stays as VIES gives it, its spaces joined.
// An address without „№“ is all street; a line of another shape goes whole into the street, so nothing is lost and the
// user splits it by hand. Null when VIES has no address.
export function addressPartsOf(line: string): AddressParts | null {
  const text = line.replace(/\s+/gu, ' ').trim();
  if (text === '' || text === NO_ADDRESS) return null;
  const place = PLACE.exec(text)?.groups;
  if (place === undefined) return { street: text, streetNumber: '', city: '', postalCode: '' };
  const address = place['address'] ?? '';
  const sign = address.indexOf('№');
  return {
    street: sign < 0 ? address : address.slice(0, sign).trim(),
    streetNumber: sign < 0 ? '' : address.slice(sign + 1).trim(),
    city: place['town'] ?? place['village'] ?? '',
    postalCode: place['postalCode'] ?? '',
  };
}
