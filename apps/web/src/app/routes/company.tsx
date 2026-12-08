import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// The screens of a company are loaded when their address is first opened, not with the shell (ADR-001 §15: every route
// is its own file; the initial load stays within its budget).
const CompanyCardScreen = lazyRouteComponent(() => import('../../screens/company-card/company-card-screen'), 'CompanyCardScreen');

// "/c/$companyId": the card of a company (ADR-001 §3: everything of a company is under /c/$companyId). The card is
// re-created for another company (key), so nothing of company A stays in company B.
export const companyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId',
  component: function CompanyRouteComponent() {
    const { companyId } = companyRoute.useParams();
    return <CompanyCardScreen key={companyId} companyId={companyId} />;
  },
});

// "/companies/new": the form "Добави фирма" (INV-82).
export const companyNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'companies/new',
  component: lazyRouteComponent(() => import('../../screens/company-new/company-new-screen'), 'CompanyNewScreen'),
});
