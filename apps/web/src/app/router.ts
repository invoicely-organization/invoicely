import { createRouter } from '@tanstack/react-router';
import { routeTree } from './routes/route-tree';

// ADR-001 §15: a link pointed at (hover, focus or touch) brings the file of its screen and, through the loader of its
// route, the data of the screen, before the click.
export const router = createRouter({ routeTree, defaultPreload: 'intent', defaultPreloadDelay: 50 });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
