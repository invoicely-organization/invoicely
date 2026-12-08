import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The read-only sections of the card of a company (INV-83), each loaded when its address is first opened or its link is
// pointed at (ADR-001 §15); the loader of a route asks the data of its screen then, and the screen does not wait for it.
// The company comes only from the address (ADR-001 §3); a section is created anew for another company (`key`).
const CompanyPeriodsScreen = lazyRouteComponent(() => import('../../screens/company-periods/company-periods-screen'), 'CompanyPeriodsScreen');
const CompanyChartScreen = lazyRouteComponent(() => import('../../screens/company-chart/company-chart-screen'), 'CompanyChartScreen');
// The services of the sections come with their screens, not with the first opening of the site.
const periodsService = () => import('../../services/periods');
const chartService = () => import('../../services/chart-accounts');
const tasksService = () => import('../../services/tasks');
// INV-86: „Задачи“ and „Срокове“ of a company, each at its own address, so the switch of the company (INV-90) can open
// the same section in another one.
const CompanyTasksScreen = lazyRouteComponent(() => import('../../screens/company-tasks/company-tasks-screen'), 'CompanyTasksScreen');
const CompanyDeadlinesScreen = lazyRouteComponent(() => import('../../screens/company-deadlines/company-deadlines-screen'), 'CompanyDeadlinesScreen');

// "/c/$companyId/periods": „Периоди“.
export const companyPeriodsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/periods',
  loader: ({ params }) => {
    void CompanyPeriodsScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(periodsService, (service) => service.prefetchPeriods(params.companyId));
  },
  component: function CompanyPeriodsRoute() {
    const { companyId } = companyPeriodsRoute.useParams();
    return <CompanyPeriodsScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/chart-accounts": „Сметкоплан“.
export const companyChartRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/chart-accounts',
  loader: ({ params }) => {
    void CompanyChartScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(chartService, (service) => service.prefetchChartAccounts(params.companyId));
  },
  component: function CompanyChartRoute() {
    const { companyId } = companyChartRoute.useParams();
    return <CompanyChartScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/tasks": „Задачи“ (INV-86 К19).
export const companyTasksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/tasks',
  loader: ({ params }) => {
    void CompanyTasksScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(tasksService, (service) => service.prefetchTasks(params.companyId));
  },
  component: function CompanyTasksRoute() {
    const { companyId } = companyTasksRoute.useParams();
    return <CompanyTasksScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/deadlines": „Срокове“, with „Напомняния“ as its second group (INV-86 К19).
export const companyDeadlinesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/deadlines',
  loader: ({ params }) => {
    void CompanyDeadlinesScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(tasksService, (service) => service.prefetchDeadlines(params.companyId));
  },
  component: function CompanyDeadlinesRoute() {
    const { companyId } = companyDeadlinesRoute.useParams();
    return <CompanyDeadlinesScreen key={companyId} companyId={companyId} />;
  },
});
