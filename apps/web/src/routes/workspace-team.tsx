import { createRoute } from '@tanstack/react-router';
import { WorkspaceScreen } from '../screens/workspace';
import { appRoute } from './app';

// "/workspace/team": "Кантора" → "Екип" (INV-85).
export const workspaceTeamRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace/team',
  component: function WorkspaceTeamRouteComponent() {
    return <WorkspaceScreen section="team" />;
  },
});
