import { createRoute, lazyRouteComponent, useNavigate } from '@tanstack/react-router';
import { appRoute } from './app';
import { prefetchWith } from './prefetch-with';

// The screen is a separate file, loaded the first time its address is opened (code splitting per route); its requests
// come with it, not in the first load (`prefetchWith`).
const ExpensesScreen = lazyRouteComponent(() => import('../../screens/expenses/expenses-screen'), 'ExpensesScreen');
const expensesService = () => import('../../services/expenses');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A type, not an interface: the route reads it back as a plain record of the address.
type ExpensesSearch = {
  /** The open expense. */
  readonly expense?: string;
};

// The open expense is in the address, so a reload keeps it and a link leads to it: "/c/<id>/expenses?expense=<id>".
// Checked by hand, not with zod: this file is in the initial load.
export function expensesSearch(search: Record<string, unknown>): ExpensesSearch {
  const { expense } = search;
  return typeof expense === 'string' && UUID.test(expense) ? { expense } : {};
}

// "/c/$companyId/expenses": the page „Разходи“ of a company. The company comes only from the address; the screen is
// created anew for another company (`key`).
export const expensesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/expenses',
  validateSearch: expensesSearch,
  loader: ({ params }) => {
    void ExpensesScreen.preload?.();
    prefetchWith(expensesService, (expenses) => expenses.prefetchPendingExpenses(params.companyId));
  },
  component: function ExpensesRoute() {
    const { companyId } = expensesRoute.useParams();
    const search = expensesSearch(expensesRoute.useSearch());
    const navigate = useNavigate();
    return (
      <ExpensesScreen
        key={companyId}
        companyId={companyId}
        expenseId={search.expense ?? null}
        onOpen={(expense) => void navigate({ to: '/c/$companyId/expenses', params: { companyId }, search: { expense } })}
        onClose={() => void navigate({ to: '/c/$companyId/expenses', params: { companyId }, search: {} })}
      />
    );
  },
});
