import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getCompany, getGetCompanyQueryKey, listCompanies, lookupEik, useGetCompany } from './generated';
import { prefetch, READ_ONCE } from './query-client';
import type { GetCompany200, ListCompanies200ItemsItem, LookupEik200 } from './generated/model';

// A company and the list of the companies of a workspace (ADR-002 §9) through the generated client (ADR-001 §4):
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

// The check digit and the data of VIES for an ЕИК (INV-82 К1–К4), as the contract answers.
export type EikLookup = LookupEik200;

// ADR-001 §4: the key of a company starts with ["company", companyId]; the list is on the level of the workspace.
export const companyKeys = {
  company: (companyId: string) => getGetCompanyQueryKey(companyId),
  list: (workspaceId: string, q: string) => ['workspace', workspaceId, 'companies', q] as const,
  listPages: (workspaceId: string, q: string) => ['workspace', workspaceId, 'companies', 'pages', q] as const,
  listAll: (workspaceId: string) => ['workspace', workspaceId, 'companies'] as const,
};

// A failed load is shown at once (ADR-001 §13); the user repeats it, not the cache. The company is read once (ADR-001
// §4): a save of its card writes the answer into the cache, and a write that changes it marks it stale.
export function useCompany(companyId: string) {
  return useGetCompany(companyId, { query: { retry: false, staleTime: READ_ONCE } });
}

// Every company of the search, all its pages of 100 read one after another into one list: the switcher needs every
// company, also past the hundredth. `enabled: false` waits until the caller needs them, so a closed switcher on „/“
// does not read every page.
export function useAllCompanies(workspaceId: string | undefined, q: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: companyKeys.list(workspaceId ?? '', q),
    queryFn: async ({ signal }): Promise<CompanyListItem[]> => {
      const first = await listCompanies(workspaceId ?? '', { q }, { signal });
      const items = [...first.items];
      let cursor = first.nextCursor;
      while (cursor !== null) {
        const page = await listCompanies(workspaceId ?? '', { q, cursor }, { signal });
        items.push(...page.items);
        cursor = page.nextCursor;
      }
      return items;
    },
    enabled: workspaceId !== undefined && enabled,
    placeholderData: keepPreviousData,
  });
}

// An answer younger than 10 s is not asked again when "/" mounts it a second time (the choice of the first screen and
// the list read the same first page: one request).
const LIST_FRESH_MS = 10_000;

// The list of „/“ by its search, page after page (ADR-001 §15: pages of 100, the next one near the end of the list).
export function useCompanyListPages(workspaceId: string | undefined, q: string) {
  return useInfiniteQuery({
    queryKey: companyKeys.listPages(workspaceId ?? '', q),
    queryFn: ({ signal, pageParam }) =>
      listCompanies(workspaceId ?? '', { ...(q === '' ? {} : { q }), ...(pageParam === null ? {} : { cursor: pageParam }) }, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: workspaceId !== undefined,
    placeholderData: keepPreviousData,
    staleTime: LIST_FRESH_MS,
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
