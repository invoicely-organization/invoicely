import { useState } from 'react';
import { useDashboardPages } from '../../services/companies';
import { usePendingTransfersInto } from '../../services/transfers';
import { currentWorkspace, useMe } from '../../services/workspaces';
import { chooseDashboard, dashboardChosen } from '../../helpers/auth/session-choice';

export type HomeScreen =
  | { readonly kind: 'loading' }
  | { readonly kind: 'dashboard' }
  | { readonly kind: 'first-company'; readonly workspaceId: string; readonly toDashboard: () => void };

type Shown = Exclude<HomeScreen['kind'], 'loading'>;

// INV-211 К3, К5, К6: the screen of "/". A workspace without companies (and without a request to move one into it,
// INV-87 К4) opens on "Добави първата си фирма" until "Към таблото", which holds for the session (helpers/auth). A workspace with a company gets the dashboard, as before; so do
// a user without a workspace yet and an error (the dashboard shows it with "Опитай пак"). The list is the first page of
// the dashboard without a search or a filter, the same request (and cache) as the dashboard's (INV-88). The answer
// stays while "/" is open:
// a new answer of the list (after the first company is saved, or on the focus of the window) does not change the
// screen under the hands of the user.
export function useHomeScreen(): HomeScreen {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const dashboard = useDashboardPages(workspaceId, { q: '', state: undefined });
  const transfers = usePendingTransfersInto(workspaceId);
  const [shown, setShown] = useState<Shown | null>(null);

  let now: HomeScreen['kind'];
  // A failed read of the requests goes to the dashboard too, which shows it with "Опитай пак" (INV-87 К4).
  const failed = me.isError || dashboard.isError || transfers.isError;
  if (dashboardChosen() || failed || (me.data !== undefined && workspaceId === undefined)) {
    now = 'dashboard';
  } else if (dashboard.data === undefined || transfers.isPending) {
    now = 'loading';
  } else {
    // INV-87 К4: a request to move a company into the workspace is on "Табло", so a workspace with one gets it too.
    const empty = (dashboard.data.pages[0]?.counts.total ?? 0) === 0 && (transfers.data?.items.length ?? 0) === 0;
    now = empty ? 'first-company' : 'dashboard';
  }
  // Kept from the first answer on (React: "storing information from previous renders").
  if (shown === null && now !== 'loading') setShown(now);

  const kind = shown ?? now;
  if (kind === 'first-company' && workspaceId !== undefined) {
    return {
      kind,
      workspaceId,
      toDashboard: () => {
        chooseDashboard();
        setShown('dashboard');
      },
    };
  }
  return kind === 'first-company' ? { kind: 'loading' } : { kind };
}
