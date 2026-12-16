import { useRouter } from '@tanstack/react-router';
import { LoginForm } from '../../fragments/auth/login-form';
import { safeReturnPath } from '../../helpers/auth/auth';
import { t } from '../../i18n/t';

interface LoginScreenProps {
  // The address the user opened before the login; "/" when there was none.
  readonly redirect: string | undefined;
}

export function LoginScreen({ redirect }: LoginScreenProps) {
  const router = useRouter();

  function goBack(): void {
    // replace: "Назад" after the login does not show the login form again.
    router.history.replace(safeReturnPath(redirect));
  }

  // The tab „Вход“ of the card of the frame before the login (screens/guest-layout): the title for a screen reader
  // (the tab shows it) and the form with its one orange button of the full width.
  return (
    <>
      <h1 className="sr-only">{t('loginScreen.title')}</h1>
      {/* A login on the way back to an invitation does not ask GET /me, which would give the invitee a
          workspace of his own; the page of the invitation makes the first request (the acceptance). */}
      <LoginForm onLoggedIn={goBack} askMe={!safeReturnPath(redirect).startsWith('/invitations/')} />
    </>
  );
}
