import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { prefetchCompany } from '../../services/companies';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The requests of the counterparties come with the file of a screen, not in the first load (`prefetchWith`).
const counterpartiesService = () => import('../../services/counterparties');

// Each screen is a separate file, loaded the first time its address is opened (ADR-001 §15: code splitting per route).
const CounterpartiesScreen = lazyRouteComponent(() => import('../../screens/counterparties/counterparties-screen'), 'CounterpartiesScreen');
const CounterpartyNewScreen = lazyRouteComponent(() => import('../../screens/counterparty-new/counterparty-new-screen'), 'CounterpartyNewScreen');
const CounterpartyCardScreen = lazyRouteComponent(() => import('../../screens/counterparty-card/counterparty-card-screen'), 'CounterpartyCardScreen');

interface CounterpartiesSearch {
  readonly q?: string;
}

// The search of the list is in the address (ADR-001 §2; INV-223 К2): "/c/<id>/counterparties?q=клиент". Checked by
// hand, not with zod: this file is in the initial load (ADR-001 §15).
function counterpartiesSearch(search: Record<string, unknown>): CounterpartiesSearch {
  const q = search['q'];
  return typeof q === 'string' && q !== '' ? { q } : {};
}

// "/c/$companyId/counterparties": the list „Контрагенти“ of a company (INV-223). The company comes only from the
// address (ADR-001 §3); the screen is created anew for another company (`key`).
export const counterpartiesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/counterparties',
  validateSearch: counterpartiesSearch,
  loaderDeps: ({ search }) => ({ q: search.q ?? '' }),
  loader: ({ params, deps }) => {
    void CounterpartiesScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(counterpartiesService, (counterparties) => counterparties.prefetchCounterparties(params.companyId, deps.q));
  },
  component: function CounterpartiesRoute() {
    const { companyId } = counterpartiesRoute.useParams();
    const { q = '' } = counterpartiesRoute.useSearch();
    const navigate = useNavigate();
    return (
      <CounterpartiesScreen
        key={companyId}
        companyId={companyId}
        q={q}
        onSearch={(next) =>
          void navigate({ to: '/c/$companyId/counterparties', params: { companyId }, search: next === '' ? {} : { q: next }, replace: true })
        }
      />
    );
  },
});

// "/c/$companyId/counterparties/new": the page „Нов контрагент“.
export const counterpartyNewRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/counterparties/new',
  loader: ({ params }) => {
    void CounterpartyNewScreen.preload?.();
    prefetchCompany(params.companyId);
  },
  component: function CounterpartyNewRoute() {
    const { companyId } = counterpartyNewRoute.useParams();
    return <CounterpartyNewScreen key={companyId} companyId={companyId} />;
  },
});

// "/c/$companyId/counterparties/$counterpartyId": the card of a counterparty, created anew for another one (`key`), so
// nothing typed for one stays in the other.
export const counterpartyCardRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/counterparties/$counterpartyId',
  loader: ({ params }) => {
    void CounterpartyCardScreen.preload?.();
    prefetchCompany(params.companyId);
    prefetchWith(counterpartiesService, (counterparties) => counterparties.prefetchCounterparty(params.companyId, params.counterpartyId));
  },
  component: function CounterpartyCardRoute() {
    const { companyId, counterpartyId } = counterpartyCardRoute.useParams();
    return <CounterpartyCardScreen key={`${companyId}/${counterpartyId}`} companyId={companyId} counterpartyId={counterpartyId} />;
  },
});
