import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { InvitationAccept } from '../../fragments/team/invitation-accept';
import { LoginForm } from '../../fragments/auth/login-form';
import { hasSession, signOut } from '../../helpers/auth/auth';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { Card, CardContent, CardHeader } from '../../components/card';
import { t } from '../../i18n/t';

interface InvitationScreenProps {
  readonly token: string;
}

type Session = 'checking' | 'none' | 'present';

// "/invitations/{token}", the link of an invitation: without a login, the login or the registration (which
// leads back here after the confirmation); with a login, the acceptance, then the workspace he joined. A refusal stays
// on the page with its text and the two ways out: "Изход" (to come back with the invited email) and "Към началото". The
// page is outside the frame of the app, so the acceptance is the first request of a new user. It looks like the login
// screen: one card on the grey canvas.
export function InvitationScreen({ token }: InvitationScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session>('checking');
  const [refused, setRefused] = useState(false);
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

  const accepted = useCallback(
    (workspaceId: string) => {
      // The user is now in the workspace of the invitation: what was cached about him is stale.
      queryClient.clear();
      router.history.replace(`/w/${workspaceId}`);
    },
    [queryClient, router],
  );

  const onRefused = useCallback(() => setRefused(true), []);

  async function logout(): Promise<void> {
    await signOut();
    queryClient.clear();
    setRefused(false);
    setSession('none');
  }

  let body;
  if (session === 'checking') {
    body = <PageState kind="loading" />;
  } else if (session === 'none') {
    body = (
      <>
        <p className="text-muted-foreground">{t('invitationScreen.loginFirst')}</p>
        <LoginForm askMe={false} onLoggedIn={() => setSession('present')} />
        <Button asChild variant="link" size="sm" className="self-center px-0">
          <Link to="/register" search={{ redirect: path }}>
            {t('invitationScreen.register')}
          </Link>
        </Button>
      </>
    );
  } else {
    body = (
      <>
        <InvitationAccept token={token} onAccepted={accepted} onRefused={onRefused} />
        {refused && (
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/">{t('invitationScreen.toStart')}</Link>
            </Button>
            <Button type="button" variant="outline" onClick={() => void logout()}>
              {t('invitationScreen.logout')}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('invitationScreen.title')}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{body}</CardContent>
      </Card>
    </main>
  );
}
