import { useState } from 'react';
import { useDashboard } from '../../entities/company';
import { currentWorkspace, useMe } from '../../entities/workspace';
import { chooseDashboard, dashboardChosen } from '../../shared/auth';

export type HomeScreen =
  | { readonly kind: 'loading' }
  | { readonly kind: 'dashboard' }
  | { readonly kind: 'first-company'; readonly workspaceId: string; readonly toDashboard: () => void };

type Shown = Exclude<HomeScreen['kind'], 'loading'>;

// INV-211 К3, К5, К6: the screen of "/". A workspace without companies opens on "Добави първата си фирма" until "Към
// таблото", which holds for the session (shared/auth). A workspace with a company gets the dashboard, as before; so do
// a user without a workspace yet and an error (the dashboard shows it with "Опитай пак"). The list is the first page of
// the dashboard without a search, the same request (and cache) as the dashboard's. The answer stays while "/" is open:
// a new answer of the list (after the first company is saved, or on the focus of the window) does not change the
// screen under the hands of the user.
export function useHomeScreen(): HomeScreen {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const dashboard = useDashboard(workspaceId, '');
  const [shown, setShown] = useState<Shown | null>(null);

  let now: HomeScreen['kind'];
  if (dashboardChosen() || me.isError || dashboard.isError || (me.data !== undefined && workspaceId === undefined)) {
    now = 'dashboard';
  } else if (dashboard.data === undefined) {
    now = 'loading';
  } else {
    now = dashboard.data.companies.items.length === 0 ? 'first-company' : 'dashboard';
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
