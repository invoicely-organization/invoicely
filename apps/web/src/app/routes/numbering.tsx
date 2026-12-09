import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The screen is a separate file, loaded the first time the address is opened (ADR-001 §15: code splitting per route;
// the initial load stays in its budget). The requests of the sequences come with it, not in the first load.
const NumberingScreen = lazyRouteComponent(() => import('../../screens/numbering/numbering-screen'), 'NumberingScreen');
const sequencesService = () => import('../../services/sequences');

// "/c/$companyId/numbering": the screen "Номерация" of a company (INV-161). The company comes only from the address
// (ADR-001 §3); the screen is created anew for another company (`key`), so nothing of company A stays in company B.
export const numberingRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/numbering',
  loader: ({ params }) => {
    void NumberingScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(sequencesService, (sequences) => sequences.prefetchSequences(params.companyId));
  },
  component: function NumberingRoute() {
    const { companyId } = numberingRoute.useParams();
    return <NumberingScreen key={companyId} companyId={companyId} />;
  },
});
