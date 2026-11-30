import { createRoute } from '@tanstack/react-router';
import { NotFoundScreen } from '../screens/not-found';
import { appRoute } from './app';

// Any other address: behind the login like the rest, and a "no such page" until its screen exists.
export const notFoundRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '$',
  component: NotFoundScreen,
});
