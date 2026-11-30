import { appRoute } from './app';
import { indexRoute } from './index';
import { loginRoute } from './login';
import { notFoundRoute } from './not-found';
import { rootRoute } from './root';

export const routeTree = rootRoute.addChildren([loginRoute, appRoute.addChildren([indexRoute, notFoundRoute])]);
