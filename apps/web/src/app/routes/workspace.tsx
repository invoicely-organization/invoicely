import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// "/workspace": the screen "Кантора" (INV-80): the name of the workspace of the user (ADR-001 §3: workspaceId comes
// from GET /me). Loaded when the address is first opened, not with the shell (ADR-001 §15: the initial load is the
// shell, the login and the dashboard, within its budget).
export const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace',
  component: lazyRouteComponent(() => import('../../screens/workspace/workspace-screen'), 'WorkspaceScreen'),
});
