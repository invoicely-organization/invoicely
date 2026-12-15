// PROTOTYPE, throwaway. The invitation the screen „Покана“ shows: the one for the persona's email, else the first
// pending one (so any persona can walk through opening a link).
import { userById, type Invitation, type World } from './prototype-store';

export function pendingInvitationFor(world: World, persona: string): Invitation | undefined {
  const email = userById(world, persona)?.email;
  return world.invitations.find((i) => i.email === email) ?? world.invitations[0];
}
