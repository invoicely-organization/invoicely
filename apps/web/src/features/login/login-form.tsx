import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { signIn } from '../../shared/auth';
import { loginSchema } from './login-schema';
import { loginTexts } from './texts';

type FormError = 'invalid-credentials' | 'unavailable' | null;

interface LoginFormProps {
  readonly onLoggedIn: () => void;
}

// The login form: "Имейл", "Парола" and "Вход". No role choice: v1 has only the accountant.
export function LoginForm({ onLoggedIn }: LoginFormProps) {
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
    <form className="login-form" noValidate onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="login-email">{loginTexts.email}</label>
        <input
          id="login-email"
          type="email"
          autoComplete="username"
          aria-invalid={emailError !== undefined}
          aria-describedby={emailError === undefined ? undefined : 'login-email-error'}
          {...register('email')}
        />
        {emailError !== undefined && (
          <p id="login-email-error" className="field-error">
            {emailError}
          </p>
        )}
      </div>
      <div className="field">
        <label htmlFor="login-password">{loginTexts.password}</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          aria-invalid={passwordError !== undefined}
          aria-describedby={passwordError === undefined ? undefined : 'login-password-error'}
          {...register('password')}
        />
        {passwordError !== undefined && (
          <p id="login-password-error" className="field-error">
            {passwordError}
          </p>
        )}
      </div>
      {formError !== null && (
        <p role="alert" className="form-error">
          {formError === 'invalid-credentials' ? loginTexts.invalidCredentials : loginTexts.unavailable}
        </p>
      )}
      <button type="submit" disabled={pending} aria-busy={pending}>
        {loginTexts.submit}
      </button>
    </form>
  );
}
