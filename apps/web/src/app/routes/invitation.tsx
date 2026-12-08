import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { rootRoute } from './root';

// The screen of an invitation is loaded when its link is opened, not with the shell (ADR-001 §15).
const InvitationScreen = lazyRouteComponent(() => import('../../screens/invitation/invitation-screen'), 'InvitationScreen');

// "/invitations/$token": the link of an invitation (INV-85). Outside the frame of the app: the invitee may have no
// account yet. The screen is re-created for another token (key).
export const invitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'invitations/$token',
  component: function InvitationRouteComponent() {
    const { token } = invitationRoute.useParams();
    return <InvitationScreen key={token} token={token} />;
  },
});
