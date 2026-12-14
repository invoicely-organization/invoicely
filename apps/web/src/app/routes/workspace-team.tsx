import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// "/workspace/team": "Кантора" → "Екип": the members, the pending invitations and "Покани". Loaded when the
// address is first opened, not with the shell.
export const workspaceTeamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace/team',
  component: lazyRouteComponent(() => import('../../screens/team/team-screen'), 'TeamScreen'),
});
