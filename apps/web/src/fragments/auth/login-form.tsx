import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { getMe } from '../../services/generated';
import { signIn } from '../../helpers/auth/auth';
import { FormField } from '../../components/form-field';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { loginSchema } from './login-schema';
import { t } from '../../i18n/t';

type FormError = 'invalid-credentials' | 'email-not-confirmed' | 'unavailable' | null;

const formErrorText: Readonly<Record<Exclude<FormError, null>, string>> = {
  'invalid-credentials': t('login.invalidCredentials'),
  // INV-80 К3: a login before the email of the registration is confirmed.
  'email-not-confirmed': t('login.emailNotConfirmed'),
  unavailable: t('login.unavailable'),
};

interface LoginFormProps {
  readonly onLoggedIn: () => void;
  // false: no GET /me right after the login. The page of an invitation (INV-85) makes the first request itself (the
  // acceptance), because GET /me would give a user without a workspace a new one of his own.
  readonly askMe?: boolean;
}

// The login form: "Имейл", "Парола" and "Вход". No role choice: v1 has only the accountant. INV-211: the fields are
// FormField (the label, the field and its error tied to it), as in every form; "Вход" is the one orange button, of the
// full width (К10).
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
      // the login the web asks GET /api/v1/me once, through services (ADR-001 §2). It does not wait for the answer:
      // the login never depends on the api.
      if (askMe) getMe().catch(() => undefined);
      onLoggedIn();
      return;
    }
    inFlight.current = false;
    setPending(false);
    setFormError(result.kind);
  });

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="email" label={t('login.email')} error={errors.email?.message}>
        <Input type="email" autoComplete="username" {...register('email')} />
      </FormField>
      <FormField name="password" label={t('login.password')} error={errors.password?.message}>
        <Input type="password" autoComplete="current-password" {...register('password')} />
      </FormField>
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formErrorText[formError]}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending} aria-busy={pending}>
        {t('login.submit')}
      </Button>
    </form>
  );
}
