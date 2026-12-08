import { createRoute, lazyRouteComponent, redirect } from '@tanstack/react-router';
import { hasSession } from '../../helpers/auth/auth';
import { guestRoute } from './guest';

// "/register?redirect=<path>" (INV-80; INV-85: from the link of an invitation, back to it after the confirmation).
// Checked by hand, not with zod: this file is in the initial load, and zod is not (ADR-001 §15: 220 KB for a first opening).
function registerSearch(search: Record<string, unknown>): { redirect?: string } {
  return typeof search['redirect'] === 'string' ? { redirect: search['redirect'] } : {};
}

// Not part of the initial load (shell, login, dashboard): the screen is a separate file, loaded the first time the
// address is opened (ADR-001 §15).
const RegistrationScreen = lazyRouteComponent(() => import('../../screens/registration/registration-screen'), 'RegistrationScreen');

// Already logged in: the workspace, not the form.
export const registerRoute = createRoute({
  getParentRoute: () => guestRoute,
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
