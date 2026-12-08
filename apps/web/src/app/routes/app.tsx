import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession } from '../../helpers/auth/auth';
import { rootRoute } from './root';

// The frame with the menu of the avatar is not in the initial load (ADR-001 §15: 220 KB for a first opening): the login screen does not
// show it. The login asks for it ahead with preloadAppLayout, so the screen after "Вход" comes as fast as before.
const AppLayout = lazyRouteComponent(() => import('../../screens/app-layout/app-layout'), 'AppLayout');

export function preloadAppLayout(): void {
  void AppLayout.preload?.();
}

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
  component: AppLayout,
});
