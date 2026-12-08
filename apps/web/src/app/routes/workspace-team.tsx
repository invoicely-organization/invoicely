import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// "/workspace/team": "Кантора" → "Екип" (INV-85): the members, the pending invitations and "Покани". Loaded when the
// address is first opened, not with the shell (ADR-001 §15).
export const workspaceTeamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace/team',
  component: lazyRouteComponent(() => import('../../screens/team/team-screen'), 'TeamScreen'),
});
