import { createRoute } from '@tanstack/react-router';
import { WorkspaceScreen } from '../screens/workspace';
import { appRoute } from './app';

// "/workspace": the screen "Кантора" (INV-80): the name of the workspace of the user (ADR-001 §3: workspaceId comes
// from GET /me).
export const workspaceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: 'workspace',
  component: WorkspaceScreen,
});
