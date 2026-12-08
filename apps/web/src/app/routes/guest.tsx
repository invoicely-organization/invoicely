import { createRoute } from '@tanstack/react-router';
import { GuestLayout } from '../../screens/guest-layout/guest-layout';
import { rootRoute } from './root';

// The screens before the login, "/login" and "/register", in their frame: the logo on the grey canvas (INV-211 К10).
// No path of its own. The frame is a few lines without data, so it is in the initial load with the login route; the
// frame after the login (routes/app.tsx) is not.
export const guestRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'guest',
  component: GuestLayout,
});
