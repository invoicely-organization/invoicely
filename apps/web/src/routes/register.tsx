import { createRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { RegistrationScreen } from '../screens/registration';
import { hasSession } from '../shared/auth';
import { rootRoute } from './root';

// "/register?redirect=<path>" (INV-80; INV-85: from the link of an invitation, back to it after the confirmation).
const registerSearch = z.object({ redirect: z.string().optional().catch(undefined) });

// Already logged in: the workspace, not the form.
export const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'register',
  validateSearch: registerSearch,
  beforeLoad: async () => {
    if (await hasSession()) throw redirect({ to: '/', replace: true });
  },
  component: function RegisterRouteComponent() {
    const { redirect: returnTo } = registerRoute.useSearch();
    return <RegistrationScreen redirect={returnTo} />;
  },
});
