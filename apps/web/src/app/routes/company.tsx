import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The screens of a company are loaded when their address is first opened, not with the shell (every route
// is its own file; the initial load stays within its budget).
const CompanyCardScreen = lazyRouteComponent(() => import('../../screens/company-card/company-card-screen'), 'CompanyCardScreen');
// The services only the bank accounts use come with them, not with the first opening of the site.
const bankAccountsService = () => import('../../services/bank-accounts');

// "/c/$companyId": „Данни на фирмата“, the card of a company (everything of a company is under /c/$companyId). The card is
// re-created for another company (key), so nothing of company A stays in company B.
export const companyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId',
  // The data of the card, asked when the link is pointed at and when the address opens; the screen does not wait.
  loader: ({ params }) => {
    void CompanyCardScreen.preload?.();
    prefetchCompany(params.companyId);
  },
  component: function CompanyRouteComponent() {
    const { companyId } = companyRoute.useParams();
    return <CompanyCardScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/bank-accounts": „Банкови сметки“ of a company, its own section (no longer on the card).
const BankAccountsScreen = lazyRouteComponent(() => import('../../screens/bank-accounts/bank-accounts-screen'), 'BankAccountsScreen');

export const bankAccountsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/bank-accounts',
  loader: ({ params }) => {
    void BankAccountsScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(bankAccountsService, (service) => service.prefetchBankAccounts(params.companyId));
  },
  component: function BankAccountsRouteComponent() {
    const { companyId } = bankAccountsRoute.useParams();
    return <BankAccountsScreen key={companyId} companyId={companyId} />;
  },
});
