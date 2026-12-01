import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiFetch } from '../../shared/api';
import { signIn } from '../../shared/auth';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { Label } from '../../shared/ui/label';
import { loginSchema } from './login-schema';
import { loginTexts } from './texts';

type FormError = 'invalid-credentials' | 'email-not-confirmed' | 'unavailable' | null;

const formErrorText: Readonly<Record<Exclude<FormError, null>, string>> = {
  'invalid-credentials': loginTexts.invalidCredentials,
  // INV-80 К3: a login before the email of the registration is confirmed.
  'email-not-confirmed': loginTexts.emailNotConfirmed,
  unavailable: loginTexts.unavailable,
};

interface LoginFormProps {
  readonly onLoggedIn: () => void;
  // false: no GET /me right after the login. The page of an invitation (INV-85) makes the first request itself (the
  // acceptance), because GET /me would give a user without a workspace a new one of his own.
  readonly askMe?: boolean;
}

// The login form: "Имейл", "Парола" and "Вход". No role choice: v1 has only the accountant.
export function LoginForm({ onLoggedIn, askMe = true }: LoginFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const [formError, setFormError] = useState<FormError>(null);
  const [pending, setPending] = useState(false);
  // К8: a second click before the first answer sends nothing. A ref, not state: the second click of a double click
  // comes before React renders the disabled button.
  const inFlight = useRef(false);

  const onSubmit = handleSubmit(async ({ email, password }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFormError(null);
    const result = await signIn(email, password);
    if (result.kind === 'ok') {
      // The first request of a new session to the api writes the login into the audit (INV-76 К16), so right after
      // the login the web asks GET /api/v1/me once, through shared/api (ADR-001 §2). It does not wait for the answer:
      // the login never depends on the api.
      if (askMe) apiFetch('/api/v1/me').catch(() => undefined);
      onLoggedIn();
      return;
    }
    inFlight.current = false;
    setPending(false);
    setFormError(result.kind);
  });

  const emailError = errors.email?.message;
  const passwordError = errors.password?.message;

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="login-email">{loginTexts.email}</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="username"
          aria-invalid={emailError !== undefined}
          aria-describedby={emailError === undefined ? undefined : 'login-email-error'}
          {...register('email')}
        />
        {emailError !== undefined && (
          <p id="login-email-error" className="text-sm text-destructive">
            {emailError}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="login-password">{loginTexts.password}</Label>
        <Input
          id="login-password"
          type="password"
          autoComplete="current-password"
          aria-invalid={passwordError !== undefined}
          aria-describedby={passwordError === undefined ? undefined : 'login-password-error'}
          {...register('password')}
        />
        {passwordError !== undefined && (
          <p id="login-password-error" className="text-sm text-destructive">
            {passwordError}
          </p>
        )}
      </div>
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formErrorText[formError]}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
        {loginTexts.submit}
      </Button>
    </form>
  );
}
