import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../shared/api';

// GET /api/v1/companies/{companyId}, GET /api/v1/workspaces/{workspaceId}/dashboard?q= and GET /api/v1/registry/eik/{eik}
// (ADR-002 §9). They are routes of M1, outside the registry of packages/shared until they move there
// (apps/api/src/common/contract M1_ROUTES), so their types are written here and they go through apiFetch (ADR-001 §2).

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

export interface DashboardCompany {
  readonly companyId: string;
  readonly companyName: string;
  readonly eik: string;
  readonly role: string;
}

export interface Dashboard {
  readonly companies: { readonly items: readonly DashboardCompany[]; readonly nextCursor: string | null };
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
  dashboardAll: (workspaceId: string) => ['workspace', workspaceId, 'dashboard'] as const,
};

export function useCompany(companyId: string) {
  return useQuery({
    queryKey: companyKeys.company(companyId),
    queryFn: () => apiFetch<Company>(`/api/v1/companies/${encodeURIComponent(companyId)}`),
    retry: false,
  });
}

export function useDashboard(workspaceId: string | undefined, q: string) {
  return useQuery({
    queryKey: companyKeys.dashboard(workspaceId ?? '', q),
    queryFn: () =>
      apiFetch<Dashboard>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId ?? '')}/dashboard?q=${encodeURIComponent(q)}`,
      ),
    enabled: workspaceId !== undefined,
    placeholderData: keepPreviousData,
  });
}

// The check digit and the data of VIES for an ЕИК (INV-82 К1–К4); the api waits for VIES at most 5 seconds.
export function lookupEik(eik: string): Promise<EikLookup> {
  return apiFetch<EikLookup>(`/api/v1/registry/eik/${encodeURIComponent(eik)}`);
}
