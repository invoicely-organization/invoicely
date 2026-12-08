import { Link, useRouter } from '@tanstack/react-router';
import { LoginForm } from '../../fragments/auth/login-form';
import { safeReturnPath } from '../../helpers/auth/auth';
import { Button } from '../../components/button';
import { Card, CardContent, CardHeader } from '../../components/card';
import { t } from '../../i18n/t';

interface LoginScreenProps {
  // The address the user opened before the login (К2); "/" when there was none.
  readonly redirect: string | undefined;
}

export function LoginScreen({ redirect }: LoginScreenProps) {
  const router = useRouter();

  function goBack(): void {
    // replace: "Назад" after the login does not show the login form again.
    router.history.replace(safeReturnPath(redirect));
  }

  // INV-211 К10: in the frame of the screens before the login (screens/guest-layout), one white card: the title "Вход",
  // the form with its one orange button of the full width, and under it "Създай профил".
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">{t('loginScreen.title')}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* INV-85: a login on the way back to an invitation does not ask GET /me, which would give the invitee a
            workspace of his own; the page of the invitation makes the first request (the acceptance). */}
        <LoginForm onLoggedIn={goBack} askMe={!safeReturnPath(redirect).startsWith('/invitations/')} />
        <Button asChild variant="link" className="self-center px-0">
          <Link to="/register">{t('loginScreen.register')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
