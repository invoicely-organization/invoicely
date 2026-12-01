import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession } from '../shared/auth';
import { rootRoute } from './root';

// "/register": the registration (INV-80). Already logged in: the workspace, not the form. Not part of the initial load
// (shell, login, dashboard): its screen is a separate file, loaded the first time the address is opened (ADR-001 §15).
export const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'register',
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/', replace: true });
  },
  component: lazyRouteComponent(() => import('../screens/registration'), 'RegistrationScreen'),
});
