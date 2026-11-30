import { useRouter } from '@tanstack/react-router';
import { LoginForm } from '../../features/login';
import { safeReturnPath } from '../../shared/auth';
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
    <main className="login-screen">
      <h1>{loginScreenTexts.title}</h1>
      <LoginForm onLoggedIn={goBack} />
    </main>
  );
}
