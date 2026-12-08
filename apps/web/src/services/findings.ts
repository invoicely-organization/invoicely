import { getListFindingsQueryKey, listFindings, useListFindings } from './generated';
import { prefetch } from './query-client';
import type { ListFindings200, ListFindings200ItemsItem } from './generated/model';

// The open findings of a company (ADR-002 §9 "Находки", INV-84): GET /companies/{companyId}/findings through the
// generated client (ADR-001 §4; in the registry since INV-222).
export type Finding = ListFindings200ItemsItem;
export type FindingsList = ListFindings200;

// The checks run in the background 30 s after a change of the company (ADR-002 §6 правило 5), so the card asks again
// every 10 s: a new, changed or closed finding shows within a minute without a reload (INV-84 К1, К3, К4, К7). TanStack
// Query does not ask while the tab is hidden.
const REFRESH_MS = 10_000;

// ADR-001 §4: the key of a company starts with ["company", companyId].
export const findingKeys = {
  open: (companyId: string) => getListFindingsQueryKey(companyId),
};

export function useCompanyFindings(companyId: string) {
  return useListFindings(companyId, { query: { refetchInterval: REFRESH_MS } });
}

export function prefetchCompanyFindings(companyId: string): void {
  prefetch(findingKeys.open(companyId), (signal) => listFindings(companyId, { signal }));
}
