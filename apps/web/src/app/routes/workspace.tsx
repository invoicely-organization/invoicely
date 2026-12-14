import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// "/workspace": the screen "Кантора": the name of the workspace of the user (workspaceId comes
// from GET /me). Loaded when the address is first opened, not with the shell (the initial load is the
// shell, the login and the list of the companies, within its budget).
export const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace',
  component: lazyRouteComponent(() => import('../../screens/workspace/workspace-screen'), 'WorkspaceScreen'),
});
