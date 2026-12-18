import { appRoute } from './app';
import { bankAccountsRoute, companyRoute } from './company';
import { counterpartiesRoute, counterpartyCardRoute, counterpartyNewRoute } from './counterparties';
import { draftPrototypeRoute } from './draft-prototype';
import { draftVatPrototypeRoute } from './draft-vat-prototype';
import { expensesRoute } from './expenses';
import { guestRoute } from './guest';
import { indexRoute } from './index';
import { invitationRoute } from './invitation';
import { loginRoute } from './login';
import { notFoundRoute } from './not-found';
import { productsRoute } from './products';
import { salesRoute } from './sales';
import { registerRoute } from './register';
import { rootRoute } from './root';
import { companyNewRoute, workspaceHomeRoute, workspacePeopleRoute, workspaceSettingsRoute } from './workspace';

export const routeTree = rootRoute.addChildren([
  guestRoute.addChildren([loginRoute, registerRoute]),
  invitationRoute,
  draftPrototypeRoute,
  draftVatPrototypeRoute,
  appRoute.addChildren([
    indexRoute,
    workspaceHomeRoute,
    workspacePeopleRoute,
    workspaceSettingsRoute,
    companyNewRoute,
    companyRoute,
    bankAccountsRoute,
    counterpartiesRoute,
    counterpartyNewRoute,
    counterpartyCardRoute,
    productsRoute,
    salesRoute,
    expensesRoute,
    notFoundRoute,
  ]),
]);
