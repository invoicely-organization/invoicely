import { appRoute } from './app';
import { bankAccountsRoute, companyRoute } from './company';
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
import { companyNewRoute, workspaceHomeRoute, workspacePeopleRoute, workspaceSettingsRoute } from './workspace';

export const routeTree = rootRoute.addChildren([
  guestRoute.addChildren([loginRoute, registerRoute]),
  invitationRoute,
  appRoute.addChildren([
    indexRoute,
    workspaceHomeRoute,
    workspacePeopleRoute,
    workspaceSettingsRoute,
    companyNewRoute,
    companyRoute,
    bankAccountsRoute,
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
