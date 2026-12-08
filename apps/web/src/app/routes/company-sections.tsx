import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// The read-only sections of the card of a company (INV-83), each loaded when its address is first opened (ADR-001 §15).
// The company comes only from the address (ADR-001 §3); a section is created anew for another company (`key`).
const CompanyPeriodsScreen = lazyRouteComponent(() => import('../../screens/company-periods/company-periods-screen'), 'CompanyPeriodsScreen');
const CompanyChartScreen = lazyRouteComponent(() => import('../../screens/company-chart/company-chart-screen'), 'CompanyChartScreen');
// INV-86: „Задачи“ and „Срокове“ of a company, each at its own address, so the switch of the company (INV-90) can open
// the same section in another one.
const CompanyTasksScreen = lazyRouteComponent(() => import('../../screens/company-tasks/company-tasks-screen'), 'CompanyTasksScreen');
const CompanyDeadlinesScreen = lazyRouteComponent(() => import('../../screens/company-deadlines/company-deadlines-screen'), 'CompanyDeadlinesScreen');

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

// "/c/$companyId/tasks": „Задачи“ (INV-86 К19).
export const companyTasksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/tasks',
  component: function CompanyTasksRoute() {
    const { companyId } = companyTasksRoute.useParams();
    return <CompanyTasksScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/deadlines": „Срокове“, with „Напомняния“ as its second group (INV-86 К19).
export const companyDeadlinesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/deadlines',
  component: function CompanyDeadlinesRoute() {
    const { companyId } = companyDeadlinesRoute.useParams();
    return <CompanyDeadlinesScreen key={companyId} companyId={companyId} />;
  },
});
