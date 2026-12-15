import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { getCompany, getGetCompanyQueryKey, listCompanies, lookupEik, useGetCompany } from './generated';
import { prefetch, READ_ONCE } from './query-client';
import type { GetCompany200, ListCompanies200ItemsItem, LookupEik200 } from './generated/model';

// A company and the list of the companies of a workspace through the generated client:
// GET /companies/{companyId} and GET /workspaces/{workspaceId}/companies. The lookup by ЕИК, GET /registry/eik/{eik},
// is `findEik` below.
export type Company = GetCompany200;

// The fields of the card a person enters.
export type CompanyFieldsValues = Pick<
  Company,
  'name' | 'vatNumber' | 'vatRegisteredFrom' | 'street' | 'streetNo' | 'city' | 'postalCode' | 'region' | 'country' | 'phone' | 'email'
>;

// A company of the list: its id, name and ЕИК.
export type CompanyListItem = ListCompanies200ItemsItem;

// The check digit and the data of VIES for an ЕИК, as the contract answers.
export type EikLookup = LookupEik200;

// The key of a company starts with ["company", companyId]; the list is on the level of the workspace.
export const companyKeys = {
  company: (companyId: string) => getGetCompanyQueryKey(companyId),
  list: (workspaceId: string, q: string) => ['workspace', workspaceId, 'companies', q] as const,
  listAll: (workspaceId: string) => ['workspace', workspaceId, 'companies'] as const,
};

// A failed load is shown at once; the user repeats it, not the cache. The company is read once: a save of its card writes the answer into the cache, and a write that changes it marks it stale.
// Without an id (the frame outside a company) nothing is asked.
export function useCompany(companyId: string | undefined) {
  return useGetCompany(companyId ?? '', { query: { enabled: companyId !== undefined, retry: false, staleTime: READ_ONCE } });
}

// An answer younger than 10 s is not asked again when another part mounts it (the sidebar, the start screen and the
// table of the workspace read the same list: one request).
const LIST_FRESH_MS = 10_000;

// Every company of the workspace the user has an access to that matches `q` (trimmed; empty is no search), by name, in
// one answer. `enabled: false` waits until the caller needs them.
function companiesQuery(workspaceId: string, search: string) {
  return {
    queryKey: companyKeys.list(workspaceId, search),
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CompanyListItem[]> =>
      (await listCompanies(workspaceId, search === '' ? {} : { q: search }, { signal })).items,
    staleTime: LIST_FRESH_MS,
  };
}

export function useCompanies(workspaceId: string | undefined, q: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    ...companiesQuery(workspaceId ?? '', q.trim()),
    enabled: workspaceId !== undefined && enabled,
    placeholderData: keepPreviousData,
  });
}

// The companies of each workspace, without a search, in the order of the ids: the same requests (and cache) as
// useCompanies with an empty `q`, so the sidebar and the start screen read each list once.
export function useWorkspacesCompanies(workspaceIds: readonly string[]) {
  return useQueries({ queries: workspaceIds.map((workspaceId) => companiesQuery(workspaceId, '')) });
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

// An api that does not answer is the same for the user as a VIES that does not: the data is typed by hand.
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

// The one line of the address VIES gives for a Bulgarian company, split into the fields of a counterparty:
// „Марагидик  №19 ет.2 ап.офис 1 обл.БУРГАС, гр.БУРГАС 8000“ is the street before „№“, the number after it up to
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
