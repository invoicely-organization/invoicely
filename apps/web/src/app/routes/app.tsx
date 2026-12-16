import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession } from '../../helpers/auth/auth';
import { rootRoute } from './root';

// The frame with the sidebar is not in the initial load: the login screen does not show it. The login asks for it ahead
// with preloadAppShell, so the screen after "Вход" comes as fast as before.
const AppShell = lazyRouteComponent(() => import('../../screens/app-shell/app-shell'), 'AppShell');

export function preloadAppShell(): void {
  void AppShell.preload?.();
}

// Every address of the product except the login. Without a session it goes to the login and remembers the address;
// after "Изход" a Back or "/" lands here again and goes to the login.
export const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ location }) => {
    if (!(await hasSession())) {
      throw redirect({ to: '/login', search: { redirect: location.href }, replace: true });
    }
  },
  component: AppShell,
});
