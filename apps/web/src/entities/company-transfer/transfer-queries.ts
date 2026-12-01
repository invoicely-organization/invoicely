import {
  getListCompanyTransfersQueryKey,
  getListWorkspaceTransfersQueryKey,
  useListCompanyTransfers,
  useListWorkspaceTransfers,
} from '../../shared/api/generated';
import type { ListCompanyTransfers200ItemsItem } from '../../shared/api/generated/model';

// The requests to move a company into another workspace (INV-87; ADR-004 S12): GET /companies/{companyId}/transfers
// and GET /workspaces/{workspaceId}/transfers through the generated client (ADR-001 §4), only the pending ones.
export type CompanyTransfer = ListCompanyTransfers200ItemsItem;

const PENDING = { status: 'pending' } as const;

// ADR-001 §4: the keys start with the company or the workspace; a move refreshes everything under them.
export const transferKeys = {
  ofCompany: (companyId: string) => getListCompanyTransfersQueryKey(companyId, PENDING),
  intoWorkspace: (workspaceId: string) => getListWorkspaceTransfersQueryKey(workspaceId, PENDING),
};

// The pending request of a company ("Чака приемане от …", К16); none while there is no request.
export function usePendingTransferOf(companyId: string) {
  const list = useListCompanyTransfers(companyId, PENDING, { query: { retry: false } });
  return { ...list, transfer: list.data?.items[0] };
}

// The pending requests into a workspace: the rows of "Табло" (К4, К17). Nothing is asked without a workspace.
export function usePendingTransfersInto(workspaceId: string | undefined) {
  return useListWorkspaceTransfers(workspaceId ?? '', PENDING, { query: { enabled: workspaceId !== undefined } });
}
