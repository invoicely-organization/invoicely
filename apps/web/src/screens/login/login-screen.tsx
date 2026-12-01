import { Link, useRouter } from '@tanstack/react-router';
import { LoginForm } from '../../features/login';
import { safeReturnPath } from '../../shared/auth';
import { Button } from '../../shared/ui/button';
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
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <h1 className="text-2xl font-extrabold tracking-tight">{loginScreenTexts.title}</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <LoginForm onLoggedIn={goBack} />
          <Button asChild variant="link" size="sm" className="self-center px-0">
            <Link to="/register">{loginScreenTexts.register}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
