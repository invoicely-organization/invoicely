import { appRoute } from './app';
import { indexRoute } from './index';
import { invitationRoute } from './invitation';
import { loginRoute } from './login';
import { notFoundRoute } from './not-found';
import { registerRoute } from './register';
import { rootRoute } from './root';
import { workspaceRoute } from './workspace';
import { workspaceTeamRoute } from './workspace-team';

export const routeTree = rootRoute.addChildren([
  loginRoute,
  registerRoute,
  invitationRoute,
  appRoute.addChildren([indexRoute, workspaceRoute, workspaceTeamRoute, notFoundRoute]),
]);
