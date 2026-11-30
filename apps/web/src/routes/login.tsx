import { createRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { LoginScreen } from '../screens/login';
import { hasSession, safeReturnPath } from '../shared/auth';
import { rootRoute } from './root';

// "/login?redirect=<the address opened without login>" (ADR-001 "11.": к входа и обратно на същия адрес).
const loginSearch = z.object({ redirect: z.string().optional().catch(undefined) });

export const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'login',
  validateSearch: loginSearch,
  beforeLoad: async ({ search }) => {
    // Already logged in: the login form has nothing to do.
    if (await hasSession()) throw redirect({ href: safeReturnPath(search.redirect), replace: true });
  },
  component: function LoginRouteComponent() {
    const { redirect: returnTo } = loginRoute.useSearch();
    return <LoginScreen redirect={returnTo} />;
  },
});
