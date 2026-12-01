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
          <LoginForm onLoggedIn={goBack} />
          <Link to="/register" className="text-center text-sm text-primary underline-offset-4 hover:underline">
            {loginScreenTexts.register}
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
