import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// The read-only sections of the card of a company (INV-83), each loaded when its address is first opened (ADR-001 §15).
// The company comes only from the address (ADR-001 §3); a section is created anew for another company (`key`).
const CompanyPeriodsScreen = lazyRouteComponent(() => import('../screens/company-periods'), 'CompanyPeriodsScreen');
const CompanyChartScreen = lazyRouteComponent(() => import('../screens/company-chart'), 'CompanyChartScreen');

// "/c/$companyId/periods": „Периоди“.
export const companyPeriodsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/periods',
  component: function CompanyPeriodsRoute() {
    const { companyId } = companyPeriodsRoute.useParams();
    return <CompanyPeriodsScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/chart-accounts": „Сметкоплан“.
export const companyChartRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/chart-accounts',
  component: function CompanyChartRoute() {
    const { companyId } = companyChartRoute.useParams();
    return <CompanyChartScreen key={companyId} companyId={companyId} />;
  },
});
