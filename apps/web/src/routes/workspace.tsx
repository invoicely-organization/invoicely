import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { appRoute } from './app';

// "/workspace": the screen "Кантора" (INV-80): the name of the workspace of the user (ADR-001 §3: workspaceId comes
// from GET /me). Not part of the initial load (shell, login, dashboard): its screen is a separate file, loaded the first
// time the address is opened (ADR-001 §15).
export const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace',
  component: lazyRouteComponent(() => import('../screens/workspace'), 'WorkspaceScreen'),
});
