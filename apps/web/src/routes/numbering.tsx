import { lazy } from 'react';
import { createRoute } from '@tanstack/react-router';
import { appRoute } from './app';

// The screen is a separate file, loaded the first time the address is opened (ADR-001 §15: code splitting per route;
// the initial load stays in its budget). Until it is there, the router shows the pending state of the route.
const NumberingScreen = lazy(() => import('../screens/numbering').then((m) => ({ default: m.NumberingScreen })));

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
