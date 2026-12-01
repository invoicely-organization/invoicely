import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession } from '../shared/auth';
import { rootRoute } from './root';

// Every address of the product except the login. Without a session it goes to the login and remembers the address
// (К2); after "Изход" a Back or "/" lands here again and goes to the login (К7).
export const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ location }) => {
    if (!(await hasSession())) {
      throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
    }
  },
  // The frame with the menu of the avatar is loaded only for a user with a session: the login never needs it
  // (ADR-001 §15: 200 KB).
  component: lazyRouteComponent(() => import('../screens/app-layout'), 'AppLayout'),
});
