import { Link, useRouter } from '@tanstack/react-router';
import { LoginForm } from '../../features/login';
import { safeReturnPath } from '../../shared/auth';
import { Card, CardContent, CardHeader } from '../../shared/ui/card';
import { loginScreenTexts } from './texts';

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

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-semibold tracking-tight">{loginScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {/* INV-85: a login on the way back to an invitation does not ask GET /me, which would give the invitee a
              workspace of his own; the page of the invitation makes the first request (the acceptance). */}
          <LoginForm onLoggedIn={goBack} askMe={!safeReturnPath(redirect).startsWith('/invitations/')} />
          <Link to="/register" className="text-center text-sm text-primary underline-offset-4 hover:underline">
            {loginScreenTexts.register}
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
