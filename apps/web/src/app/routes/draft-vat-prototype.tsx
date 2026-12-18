import { createRoute } from '@tanstack/react-router';
import { DraftVatPrototypeScreen } from '../../screens/draft-vat-prototype/draft-vat-prototype-screen';
import { rootRoute } from './root';

// PROTOTYPE, throwaway: /prototype/chernova-dds, outside the login and without the api (see the screen's file).
export const draftVatPrototypeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'prototype/chernova-dds',
  validateSearch: (search: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of ['v', 'co', 'cp']) {
      const v = search[k];
      if (typeof v === 'string' && v !== '') out[k] = v;
    }
    return out;
  },
  component: DraftVatPrototypeScreen,
});
