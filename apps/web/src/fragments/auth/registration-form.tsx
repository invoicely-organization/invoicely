import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { signUp } from '../../helpers/auth/auth';
import { FormField } from '../../components/form-field';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { registrationSchema } from './registration-schema';
import { t } from '../../i18n/t';

type State = { kind: 'form' } | { kind: 'unavailable' } | { kind: 'sent'; email: string };

// "Име", "Имейл", "Парола" and "Създай профил". A form with a wrong field sends
// nothing; after the registration (also with an email that already has an account) the same "Пратихме ти писмо на
// {имейл}…".
// `returnTo`: the path the login after the confirmation leads to (the link of an invitation, so the
// registration through the link makes no workspace of its own). `fixedEmail`: the email of the invitation, shown and
// not changed.
export function RegistrationForm({
  returnTo,
  fixedEmail,
}: {
  readonly returnTo?: string | undefined;
  readonly fixedEmail?: string | undefined;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(registrationSchema), defaultValues: { name: '', email: fixedEmail ?? '', password: '' } });
  const [state, setState] = useState<State>({ kind: 'form' });
  const [pending, setPending] = useState(false);
  // A second click before the first answer sends nothing (the second click comes before React renders the disabled
  // button).
  const inFlight = useRef(false);

  const onSubmit = handleSubmit(async ({ name, email, password }) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    const result = await signUp(name, email, password, returnTo);
    inFlight.current = false;
    setPending(false);
    setState(result.kind === 'sent' ? { kind: 'sent', email } : { kind: 'unavailable' });
  });

  if (state.kind === 'sent') {
    return (
      <p role="status" className="text-sm">
        {t('registration.sent', { email: state.email })}
      </p>
    );
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="name" label={t('registration.name')} error={errors.name?.message}>
        <Input type="text" autoComplete="name" {...register('name')} />
      </FormField>
      <FormField
        name="email"
        label={t('registration.email')}
        hint={fixedEmail === undefined ? undefined : t('login.fixedEmail')}
        error={errors.email?.message}
      >
        <Input type="email" autoComplete="username" readOnly={fixedEmail !== undefined} {...register('email')} />
      </FormField>
      <FormField name="password" label={t('registration.password')} error={errors.password?.message}>
        <Input type="password" autoComplete="new-password" {...register('password')} />
      </FormField>
      {state.kind === 'unavailable' && (
        <p role="alert" className="text-sm text-destructive">
          {t('registration.unavailable')}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending} aria-busy={pending}>
        {t('registration.submit')}
      </Button>
    </form>
  );
}
