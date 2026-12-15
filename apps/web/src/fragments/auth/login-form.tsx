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
  // A login before the email of the registration is confirmed.
  'email-not-confirmed': t('login.emailNotConfirmed'),
  unavailable: t('login.unavailable'),
};

interface LoginFormProps {
  readonly onLoggedIn: () => void;
  // false: no GET /me right after the login. The page of an invitation makes the first request itself (the
  // acceptance), because GET /me would give a user without a workspace a new one of his own.
  readonly askMe?: boolean;
  // The email of an invitation: the field shows it and cannot be changed.
  readonly fixedEmail?: string | undefined;
}

// The login form: "Имейл", "Парола" and "Вход". No role choice: there are no roles (ADR-0002). The fields are
// FormField (the label, the field and its error tied to it), as in every form; "Вход" is the one orange button, of the
// full width. With `fixedEmail` (the link of an invitation) the email is that one and the button is „Влез и приеми“.
export function LoginForm({ onLoggedIn, askMe = true, fixedEmail }: LoginFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: fixedEmail ?? '', password: '' } });
  const [formError, setFormError] = useState<FormError>(null);
  const [pending, setPending] = useState(false);
  // A second click before the first answer sends nothing. A ref, not state: the second click of a double click
  // comes before React renders the disabled button.
  const inFlight = useRef(false);

  const onSubmit = handleSubmit(async ({ email, password }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFormError(null);
    const result = await signIn(email, password);
    if (result.kind === 'ok') {
      // The first request of a new session to the api writes the login into the audit, so right after
      // the login the web asks GET /api/v1/me once, through services. It does not wait for the answer:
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
      <FormField
        name="email"
        label={t('login.email')}
        hint={fixedEmail === undefined ? undefined : t('login.fixedEmail')}
        error={errors.email?.message}
      >
        <Input type="email" autoComplete="username" readOnly={fixedEmail !== undefined} {...register('email')} />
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
        {fixedEmail === undefined ? t('login.submit') : t('login.submitAndAccept')}
      </Button>
    </form>
  );
}
