import { useQuery } from '@tanstack/react-query';
import type { FindingSeverity } from '@invoicely/shared';
import { apiFetch } from '../../shared/api';

// GET /api/v1/companies/{companyId}/findings (ADR-002 §9 "Находки", INV-84): the open findings of a company. A route of
// M1, outside the registry of packages/shared until it moves there (apps/api/src/common/contract M1_ROUTES), so its
// types are written here and it goes through apiFetch (ADR-001 §2). The fields are those of FindingView of the api
// module checks that the screen reads.

export interface Finding {
  readonly id: string;
  readonly checkCode: string;
  readonly severity: FindingSeverity;
  // The text the card shows as it is (ADR-003 §17 `findings.message`).
  readonly message: string;
  // ADR-002 §8 "Версия": a dismissal sends the version the user saw.
  readonly version: number;
}

export interface FindingsList {
  readonly items: readonly Finding[];
  readonly nextCursor: string | null;
}

// The checks run in the background 30 s after a change of the company (ADR-002 §6 правило 5), so the card asks again
// every 10 s: a new, changed or closed finding shows within a minute without a reload (INV-84 К1, К3, К4, К7). TanStack
// Query does not ask while the tab is hidden.
const REFRESH_MS = 10_000;

// ADR-001 §4: the key of a company starts with ["company", companyId].
export const findingKeys = {
  open: (companyId: string) => ['company', companyId, 'findings'] as const,
};

export function useCompanyFindings(companyId: string) {
  return useQuery({
    queryKey: findingKeys.open(companyId),
    queryFn: () => apiFetch<FindingsList>(`/api/v1/companies/${encodeURIComponent(companyId)}/findings`),
    refetchInterval: REFRESH_MS,
  });
}
