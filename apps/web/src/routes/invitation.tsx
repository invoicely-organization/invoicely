import { createRoute } from '@tanstack/react-router';
import { InvitationScreen } from '../screens/invitation';
import { rootRoute } from './root';

// "/invitations/$token": the link of an invitation (INV-85). Outside the frame of the app, with its own login.
export const invitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'invitations/$token',
  component: function InvitationRouteComponent() {
    const { token } = invitationRoute.useParams();
    return <InvitationScreen key={token} token={token} />;
  },
});
