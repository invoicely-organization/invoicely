import { appRoute } from './app';
import { companyNewRoute, companyRoute } from './company';
import { companyChartRoute, companyDeadlinesRoute, companyPeriodsRoute, companyTasksRoute } from './company-sections';
import { counterpartiesRoute, counterpartyCardRoute, counterpartyNewRoute } from './counterparties';
import { guestRoute } from './guest';
import { indexRoute } from './index';
import { invitationRoute } from './invitation';
import { loginRoute } from './login';
import { notFoundRoute } from './not-found';
import { numberingRoute } from './numbering';
import { productsRoute } from './products';
import { invoiceEditRoute, invoiceNewRoute, invoiceRoute, salesRoute } from './sales';
import { registerRoute } from './register';
import { rootRoute } from './root';
import { workspaceRoute } from './workspace';
import { workspaceTeamRoute } from './workspace-team';

export const routeTree = rootRoute.addChildren([
  guestRoute.addChildren([loginRoute, registerRoute]),
  invitationRoute,
  appRoute.addChildren([
    indexRoute,
    workspaceRoute,
    workspaceTeamRoute,
    companyNewRoute,
    companyRoute,
    companyPeriodsRoute,
    companyChartRoute,
    companyTasksRoute,
    companyDeadlinesRoute,
    numberingRoute,
    counterpartiesRoute,
    counterpartyNewRoute,
    counterpartyCardRoute,
    productsRoute,
    salesRoute,
    invoiceNewRoute,
    invoiceEditRoute,
    invoiceRoute,
    notFoundRoute,
  ]),
]);
