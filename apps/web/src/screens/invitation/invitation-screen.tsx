import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { InvitationAccept } from '../../features/invitation-accept';
import { LoginForm } from '../../features/login';
import { hasSession, signOut } from '../../shared/auth';
import { PageState } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { invitationScreenTexts } from './texts';

interface InvitationScreenProps {
  readonly token: string;
}

type Session = 'checking' | 'none' | 'present';

// "/invitations/{token}", the link of an invitation (INV-85): without a login, the login or the registration (which
// leads back here after the confirmation); with a login, the acceptance, then the workspace on "/". The page is outside
// the frame of the app: the frame asks GET /me, which would give a user without a workspace one of his own (К4).
export function InvitationScreen({ token }: InvitationScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session>('checking');
  const path = `/invitations/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    void hasSession().then((yes) => {
      if (live) setSession(yes ? 'present' : 'none');
    });
    return () => {
      live = false;
    };
  }, []);

  const accepted = useCallback(() => {
    // The user is now in the workspace of the invitation: what was cached about him is stale.
    queryClient.clear();
    router.history.replace('/');
  }, [queryClient, router]);

  async function logout(): Promise<void> {
    await signOut();
    queryClient.clear();
    setSession('none');
  }

  let body;
  if (session === 'checking') {
    body = <PageState kind="loading" />;
  } else if (session === 'none') {
    body = (
      <>
        <p className="text-sm text-muted-foreground">{invitationScreenTexts.loginFirst}</p>
        <LoginForm askMe={false} onLoggedIn={() => setSession('present')} />
        <Link
          to="/register"
          search={{ redirect: path }}
          className="text-center text-sm text-primary underline-offset-4 hover:underline"
        >
          {invitationScreenTexts.register}
        </Link>
      </>
    );
  } else {
    body = (
      <>
        <InvitationAccept token={token} onAccepted={accepted} />
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={() => void logout()}>
            {invitationScreenTexts.logout}
          </Button>
          <Link to="/" className="self-center text-sm text-primary underline-offset-4 hover:underline">
            {invitationScreenTexts.toStart}
          </Link>
        </div>
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold tracking-tight">{invitationScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{body}</CardContent>
      </Card>
    </main>
  );
}
