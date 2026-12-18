import { createRoute } from '@tanstack/react-router';
import { VatBasisPrototypeScreen } from '../../screens/vat-basis-prototype/vat-basis-prototype-screen';
import { rootRoute } from './root';

// PROTOTYPE, throwaway: /prototype/bez-dds, outside the login and without the api (see the screen's file).
export const vatBasisPrototypeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'prototype/bez-dds',
  validateSearch: (search: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of ['v', 'cp']) {
      const v = search[k];
      if (typeof v === 'string' && v !== '') out[k] = v;
    }
    return out;
  },
  component: VatBasisPrototypeScreen,
});
