import { Suspense } from 'react';
import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import type { CompaniesSearch } from '../../screens/companies/companies-screen';
import { useHomeScreen } from '../../screens/home/use-home-screen';
import { PageState } from '../../components/page-state';
import { appRoute } from './app';

// The list of the companies is a file of its own: the login does not bring it, and the route asks for it
// at once, next to the data, so it is there when "/" is shown.
const CompaniesScreen = lazyRouteComponent(() => import('../../screens/companies/companies-screen'), 'CompaniesScreen');

// The first screen is loaded only when it is shown: it brings the form of "Добави фирма", which a
// workspace with companies never needs on "/".
const FirstCompanyScreen = lazyRouteComponent(() => import('../../screens/first-company/first-company-screen'), 'FirstCompanyScreen');

// "/": the companies of the workspace. A workspace without companies opens on the first screen "Добави
// първата си фирма" instead, until "Към фирмите".
function IndexRouteComponent() {
  const home = useHomeScreen();
  const search = indexRoute.useSearch();
  const navigate = useNavigate();
  if (home.kind === 'loading') return <PageState kind="loading" />;
  if (home.kind === 'companies') {
    return (
      <Suspense fallback={<PageState kind="loading" />}>
        <CompaniesScreen search={search} onSearchChange={(next) => void navigate({ to: '/', search: next, replace: true })} />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<PageState kind="loading" />}>
      <FirstCompanyScreen workspaceId={home.workspaceId} onToCompanies={home.toCompanies} />
    </Suspense>
  );
}

// The search of the list is in the address: "/?q=фирма". Checked by hand, not with zod: this file is in
// the initial load.
function companiesSearch(search: Record<string, unknown>): CompaniesSearch {
  const q = search['q'];
  return typeof q === 'string' && q !== '' ? { q } : {};
}

export const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  validateSearch: companiesSearch,
  loader: () => {
    void CompaniesScreen.preload?.();
  },
  component: IndexRouteComponent,
});
