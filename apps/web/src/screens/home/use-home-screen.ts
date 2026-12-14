import { useState } from 'react';
import { useCompanyListPages } from '../../services/companies';
import { currentWorkspace, useMe } from '../../services/workspaces';
import { chooseDashboard, dashboardChosen } from '../../helpers/auth/session-choice';

export type HomeScreen =
  | { readonly kind: 'loading' }
  | { readonly kind: 'companies' }
  | { readonly kind: 'first-company'; readonly workspaceId: string; readonly toCompanies: () => void };

type Shown = Exclude<HomeScreen['kind'], 'loading'>;

// INV-211 К3, К5, К6: the screen of "/". A workspace without companies opens on "Добави първата си фирма" until "Към
// таблото", which holds for the session (helpers/auth). A workspace with a company gets the list of the companies; so
// do a user without a workspace yet and an error (the list shows it with "Опитай пак"). The list is its first page
// without a search, the same request (and cache) as the list's. The answer stays while "/" is open: a new answer (after
// the first company is saved, or on the focus of the window) does not change the screen under the hands of the user.
export function useHomeScreen(): HomeScreen {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;
  const list = useCompanyListPages(workspaceId, '');
  const [shown, setShown] = useState<Shown | null>(null);

  let now: HomeScreen['kind'];
  if (dashboardChosen() || me.isError || list.isError || (me.data !== undefined && workspaceId === undefined)) {
    now = 'companies';
  } else if (list.data === undefined) {
    now = 'loading';
  } else {
    now = (list.data.pages[0]?.items.length ?? 0) === 0 ? 'first-company' : 'companies';
  }
  // Kept from the first answer on (React: "storing information from previous renders").
  if (shown === null && now !== 'loading') setShown(now);

  const kind = shown ?? now;
  if (kind === 'first-company' && workspaceId !== undefined) {
    return {
      kind,
      workspaceId,
      toCompanies: () => {
        chooseDashboard();
        setShown('companies');
      },
    };
  }
  return kind === 'first-company' ? { kind: 'loading' } : { kind };
}
