import { createRoute } from '@tanstack/react-router';
import { ExpensePrototypeScreen } from '../../screens/expense-prototype/expense-prototype-screen';
import { appRoute } from './app';

// PROTOTYPE, throwaway: "/c/$companyId/expenses", the section „Разходи“ inside the real frame A+ (see the screen's file).
export const expensePrototypeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'c/$companyId/expenses',
  validateSearch: (search: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of ['v', 'doc', 'phone', 'filter']) {
      // The router reads ?v=2 as the number 2.
      const v = search[k];
      if ((typeof v === 'string' && v !== '') || typeof v === 'number') out[k] = String(v);
    }
    return out;
  },
  component: ExpensePrototypeScreen,
});
