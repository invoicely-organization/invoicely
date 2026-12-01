import { createRoute } from '@tanstack/react-router';
import { NumberingScreen } from '../screens/numbering';
import { appRoute } from './app';

// "/c/$companyId/numbering": the screen "Номерация" of a company (INV-161). The company comes only from the address
// (ADR-001 §3); the screen is created anew for another company (`key`), so nothing of company A stays in company B.
export const numberingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/numbering',
  component: function NumberingRoute() {
    const { companyId } = numberingRoute.useParams();
    return <NumberingScreen key={companyId} companyId={companyId} />;
  },
});
