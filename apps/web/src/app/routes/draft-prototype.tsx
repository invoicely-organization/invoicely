import { createRoute } from '@tanstack/react-router';
import { DraftPrototypeScreen } from '../../screens/draft-prototype/draft-prototype-screen';
import { rootRoute } from './root';

// PROTOTYPE, throwaway: /prototype/chernova, outside the login and without the api (see the screen's file).
export const draftPrototypeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'prototype/chernova',
  validateSearch: (search: Record<string, unknown>): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const k of ['v', 'state']) {
      const v = search[k];
      if (typeof v === 'string' && v !== '') out[k] = v;
    }
    return out;
  },
  component: DraftPrototypeScreen,
});
