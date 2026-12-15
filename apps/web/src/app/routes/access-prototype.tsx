import { createRoute } from '@tanstack/react-router';
import { AccessPrototypeScreen } from '../../screens/access-prototype/access-prototype-screen';
import type { PrototypeSearch } from '../../screens/access-prototype/use-prototype-nav';
import { rootRoute } from './root';

// PROTOTYPE, throwaway: /prototype/access, outside the login and without the api (see the screen's file).
export const accessPrototypeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'prototype/access',
  validateSearch: (search: Record<string, unknown>): PrototypeSearch => {
    const out: Record<string, string> = {};
    for (const k of ['variant', 'persona', 'screen', 'ws', 'company', 'section']) {
      const v = search[k];
      if (typeof v === 'string' && v !== '') out[k] = v;
    }
    return out;
  },
  component: AccessPrototypeScreen,
});
