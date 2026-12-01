import { Suspense } from 'react';
import { createRoute } from '@tanstack/react-router';
import { DashboardScreen } from '../screens/dashboard';
import { FirstCompanyScreen, useHomeScreen } from '../screens/first-company';
import { PageState } from '../shared/components';
import { appRoute } from './app';

// "/": the dashboard of the workspace (ADR-001 "3."). INV-211 К3–К6: a workspace without companies opens on the first
// screen "Добави първата си фирма" instead, until "Към таблото". It is a screen of its own, not a part of the dashboard
// (INV-88 rewrites the dashboard).
function IndexRouteComponent() {
  const home = useHomeScreen();
  if (home.kind === 'loading') return <PageState kind="loading" />;
  if (home.kind === 'dashboard') return <DashboardScreen />;
  return (
    <Suspense fallback={<PageState kind="loading" />}>
      <FirstCompanyScreen workspaceId={home.workspaceId} onToDashboard={home.toDashboard} />
    </Suspense>
  );
}

export const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/',
  component: IndexRouteComponent,
});
