import { Suspense } from 'react';
import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import type { DashboardSearch } from '../../screens/dashboard/dashboard-screen';
import { GetDashboardState } from '../../services/generated/model';
import { useHomeScreen } from '../../screens/home/use-home-screen';
import { PageState } from '../../components/page-state';
import { appRoute } from './app';

// The dashboard is a file of its own (ADR-001 §15): the login does not bring it, and the route asks for it at once,
// next to the data, so it is there when "/" is shown.
const DashboardScreen = lazyRouteComponent(() => import('../../screens/dashboard/dashboard-screen'), 'DashboardScreen');

// The first screen is loaded only when it is shown (ADR-001 §15): it brings the form of "Добави фирма", which a
// workspace with companies never needs on "/".
const FirstCompanyScreen = lazyRouteComponent(() => import('../../screens/first-company/first-company-screen'), 'FirstCompanyScreen');

// "/": the dashboard of the workspace (ADR-001 "3."). INV-211 К3–К6: a workspace without companies opens on the first
// screen "Добави първата си фирма" instead, until "Към таблото". It is a screen of its own, not a part of the dashboard
// (INV-88 rewrites the dashboard).
function IndexRouteComponent() {
  const home = useHomeScreen();
  const search = indexRoute.useSearch();
  const navigate = useNavigate();
  if (home.kind === 'loading') return <PageState kind="loading" />;
  if (home.kind === 'dashboard') {
    return (
      <Suspense fallback={<PageState kind="loading" />}>
        <DashboardScreen search={search} onSearchChange={(next) => void navigate({ to: '/', search: next, replace: true })} />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<PageState kind="loading" />}>
      <FirstCompanyScreen workspaceId={home.workspaceId} onToDashboard={home.toDashboard} />
    </Suspense>
  );
}

// The filters of the list of „Табло“ are in the address (ADR-001 §2: the screen "държи филтрите в адреса"; INV-88 К1,
// К7, К10): "/?state=red&q=фирма". Checked by hand, not with zod: this file is in the initial load (ADR-001 §15).
const FILTERS: readonly unknown[] = Object.values(GetDashboardState);

function isFilter(value: unknown): value is NonNullable<DashboardSearch['state']> {
  return FILTERS.includes(value);
}

function dashboardSearch(search: Record<string, unknown>): DashboardSearch {
  const state = search['state'];
  const q = search['q'];
  return { ...(isFilter(state) ? { state } : {}), ...(typeof q === 'string' && q !== '' ? { q } : {}) };
}

export const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  validateSearch: dashboardSearch,
  loader: () => {
    void DashboardScreen.preload?.();
  },
  component: IndexRouteComponent,
});
