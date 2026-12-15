import { createRoute } from '@tanstack/react-router';
import { InvoicePrototypeScreen } from '../../screens/invoice-prototype/invoice-prototype-screen';
import { rootRoute } from './root';

// PROTOTYPE, throwaway: /prototype/faktura, outside the login and without the api (see the screen's file).
export const invoicePrototypeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'prototype/faktura',
  validateSearch: (search: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of ['v', 'frame', 'doc', 'filter', 'persona', 'screen', 'ws', 'company', 'section']) {
      // The router reads ?v=2 as the number 2.
      const v = search[k];
      if ((typeof v === 'string' && v !== '') || typeof v === 'number') out[k] = String(v);
    }
    return out;
  },
  component: InvoicePrototypeScreen,
});
