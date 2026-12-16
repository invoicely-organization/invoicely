import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { InvitationAccept } from '../../fragments/people/invitation-accept';
import { LoginForm } from '../../fragments/auth/login-form';
import { RegistrationForm } from '../../fragments/auth/registration-form';
import { GuestFrame } from '../../fragments/auth/guest-frame';
import { hasSession, signOut } from '../../helpers/auth/auth';
import { ApiError } from '../../helpers/api-error';
import { useInvitationCard, type InvitationCard } from '../../services/people';
import { PageState } from '../../components/page-state';
import { Alert, AlertDescription } from '../../components/alert';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { CardDescription, CardTitle } from '../../components/card';
import { t } from '../../i18n/t';

interface InvitationScreenProps {
  readonly token: string;
}

type Session = 'checking' | 'none' | 'present';

// The head of the card (the prototype's InvitationSummaryA): who invites, into which workspace, to which companies.
// Nothing else of the workspace: the card of the api has only these.
function InvitationSummary({ card }: { readonly card: InvitationCard }) {
  return (
    <div className="flex flex-col gap-2">
      <Badge variant="warning">{t('invitationScreen.badge')}</Badge>
      <CardTitle>
        <h1 className="wrap-break-word">{t('invitationScreen.invites', { inviter: card.inviterName, workspace: card.workspaceName })}</h1>
      </CardTitle>
      <CardDescription className="wrap-break-word">
        {t('invitationScreen.access', {
          companies: card.allCompanies ? t('invitationScreen.allCompanies') : card.companyNames.join(', '),
        })}
      </CardDescription>
    </div>
  );
}

// Without a login: „Създай профил“ with the email of the invitation (the confirmation leads back here), or „Влез и
// приеми“ with the same email. The other way is one link under the form.
function Guest({ card, path, onLoggedIn }: { readonly card: InvitationCard; readonly path: string; readonly onLoggedIn: () => void }) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  return mode === 'register' ? (
    <>
      <RegistrationForm fixedEmail={card.email} returnTo={path} />
      <p className="text-center text-sm text-muted-foreground">
        {t('invitationScreen.haveProfile')}{' '}
        <Button type="button" variant="link" size="sm" className="h-auto min-h-11 px-0" onClick={() => setMode('login')}>
          {t('invitationScreen.loginAndAccept')}
        </Button>
      </p>
    </>
  ) : (
    <>
      <LoginForm fixedEmail={card.email} askMe={false} onLoggedIn={onLoggedIn} />
      <p className="text-center text-sm text-muted-foreground">
        {t('invitationScreen.noProfile')}{' '}
        <Button type="button" variant="link" size="sm" className="h-auto min-h-11 px-0" onClick={() => setMode('register')}>
          {t('invitationScreen.register')}
        </Button>
      </p>
    </>
  );
}

// "/invitations/{token}", the link of an invitation: the login card with the invitation on top. Without a login,
// „Създай профил“ or „Влез и приеми“ with the fixed email; with a login, the acceptance, then the workspace he joined.
// A link that is unknown, used, cancelled or expired shows only its text. A refusal of the acceptance stays on the page
// with its text and the two ways out: "Изход" (to come back with the invited email) and "Към началото". The page is
// outside the frame of the app, so the acceptance is the first request of a new user.
export function InvitationScreen({ token }: InvitationScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const card = useInvitationCard(token);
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

  const toStart = (
    <Button asChild>
      <Link to="/">{t('invitationScreen.toStart')}</Link>
    </Button>
  );

  if (card.isError) {
    return (
      <GuestFrame header={<h1 className="text-2xl font-extrabold tracking-tight">{t('invitationScreen.title')}</h1>}>
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{card.error instanceof ApiError ? card.error.message : t('invitationScreen.loadError')}</p>
          </AlertDescription>
        </Alert>
        <div className="flex flex-wrap gap-2">{toStart}</div>
      </GuestFrame>
    );
  }
  if (card.data === undefined || session === 'checking') {
    return (
      <GuestFrame header={<h1 className="text-2xl font-extrabold tracking-tight">{t('invitationScreen.title')}</h1>}>
        <PageState kind="loading" />
      </GuestFrame>
    );
  }

  return (
    <GuestFrame header={<InvitationSummary card={card.data} />}>
      {session === 'none' ? (
        <Guest card={card.data} path={path} onLoggedIn={() => setSession('present')} />
      ) : (
        <>
          <InvitationAccept token={token} onAccepted={accepted} onRefused={onRefused} />
          {refused && (
            <div className="flex flex-wrap gap-2">
              {toStart}
              <Button type="button" variant="outline" onClick={() => void logout()}>
                {t('invitationScreen.logout')}
              </Button>
            </div>
          )}
        </>
      )}
    </GuestFrame>
  );
}
