import { createRoute } from '@tanstack/react-router';
import { CompanyCardScreen } from '../screens/company-card';
import { CompanyNewScreen } from '../screens/company-new';
import { appRoute } from './app';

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
  component: CompanyNewScreen,
});
