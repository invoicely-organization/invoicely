import { useWorkspacesCompanies } from '../../services/companies';
import { isOwnWorkspace, managesWorkspace, useMe } from '../../services/workspaces';
import { startWorkspaceId } from './start-workspace';

// A workspace of the user as the frame shows it: its name, whether he created it („Твоето пространство“), whether he
// manages it, and how many companies he sees in it (undefined while the list loads).
export interface WorkspaceEntry {
  readonly id: string;
  readonly name: string;
  readonly own: boolean;
  readonly manages: boolean;
  readonly companies: number | undefined;
}

// The workspaces of GET /me with the count of the companies the user sees in each (the list of each workspace, the
// same request as the sidebar's), and the one that opens after the login. A list that fails counts as no companies, so
// the start does not wait for it forever.
export function useWorkspaces() {
  const me = useMe();
  const mine = me.data?.workspaces ?? [];
  const lists = useWorkspacesCompanies(mine.map((w) => w.id));
  const workspaces: WorkspaceEntry[] = mine.map((w, i) => {
    const list = lists[i];
    return {
      id: w.id,
      name: w.name,
      own: isOwnWorkspace(w),
      manages: managesWorkspace(w),
      companies: list?.isError === true ? 0 : list?.data?.length,
    };
  });
  return { me, workspaces, startId: startWorkspaceId(workspaces) };
}
