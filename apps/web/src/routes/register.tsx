import { createRoute, redirect } from '@tanstack/react-router';
import { RegistrationScreen } from '../screens/registration';
import { hasSession } from '../shared/auth';
import { rootRoute } from './root';

// "/register": the registration (INV-80). Already logged in: the workspace, not the form.
export const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'register',
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/', replace: true });
  },
  component: RegistrationScreen,
});
