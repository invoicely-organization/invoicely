import { useEffect } from 'react';
import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession, safeReturnPath } from '../../helpers/auth/auth';
import { preloadAppLayout } from './app';
import { guestRoute } from './guest';

// "/login?redirect=<the address opened without login>" (ADR-001 "11.": к входа и обратно на същия адрес).
// Checked by hand, not with zod: this file is in the initial load, and zod is not (ADR-001 §15: 220 KB for a first opening).
function loginSearch(search: Record<string, unknown>): { redirect?: string } {
  return typeof search['redirect'] === 'string' ? { redirect: search['redirect'] } : {};
}

// The login screen with its form (react-hook-form, zod) is loaded only at "/login": a user with a session never
// needs it.
const LoginScreen = lazyRouteComponent(() => import('../../screens/login/login-screen'), 'LoginScreen');

export const loginRoute = createRoute({
  getParentRoute: () => guestRoute,
  path: 'login',
  validateSearch: loginSearch,
  beforeLoad: async ({ search }) => {
    // Already logged in: the login form has nothing to do.
    if (await hasSession()) throw redirect({ href: safeReturnPath(search.redirect), replace: true });
  },
  component: function LoginRouteComponent() {
    const { redirect: returnTo } = loginRoute.useSearch();
    // While the user types, the frame of the screens after the login is fetched: "Вход" does not wait for it.
    useEffect(preloadAppLayout, []);
    return <LoginScreen redirect={returnTo} />;
  },
});
