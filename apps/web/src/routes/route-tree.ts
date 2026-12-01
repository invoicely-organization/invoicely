import { appRoute } from './app';
import { indexRoute } from './index';
import { loginRoute } from './login';
import { notFoundRoute } from './not-found';
import { registerRoute } from './register';
import { rootRoute } from './root';
import { workspaceRoute } from './workspace';

export const routeTree = rootRoute.addChildren([
  loginRoute,
  registerRoute,
  appRoute.addChildren([indexRoute, workspaceRoute, notFoundRoute]),
]);
