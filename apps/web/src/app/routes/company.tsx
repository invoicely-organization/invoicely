import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { prefetchBankAccounts } from '../../services/bank-accounts';
import { prefetchCompany } from '../../services/companies';
import { prefetchCompanyFindings } from '../../services/findings';
import { appRoute } from './app';

// The screens of a company are loaded when their address is first opened, not with the shell (ADR-001 §15: every route
// is its own file; the initial load stays within its budget).
const CompanyCardScreen = lazyRouteComponent(() => import('../../screens/company-card/company-card-screen'), 'CompanyCardScreen');

// "/c/$companyId": the card of a company (ADR-001 §3: everything of a company is under /c/$companyId). The card is
// re-created for another company (key), so nothing of company A stays in company B.
export const companyRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId',
  // The data of the card, asked when the link is pointed at and when the address opens; the screen does not wait.
  loader: ({ params }) => {
    void CompanyCardScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchBankAccounts(params.companyId);
    prefetchCompanyFindings(params.companyId);
  },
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
