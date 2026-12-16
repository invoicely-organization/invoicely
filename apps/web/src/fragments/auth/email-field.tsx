import type { UseFormRegisterReturn } from 'react-hook-form';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { t } from '../../i18n/t';

interface EmailFieldProps {
  readonly label: string;
  readonly error: string | undefined;
  readonly registration: UseFormRegisterReturn<'email'>;
  // The email of an invitation: the field shows it with a hint and cannot be changed.
  readonly fixedEmail: string | undefined;
}

// „Имейл“ of the login and of the registration.
export function EmailField({ label, error, registration, fixedEmail }: EmailFieldProps) {
  return (
    <FormField name="email" label={label} hint={fixedEmail === undefined ? undefined : t('login.fixedEmail')} error={error}>
      <Input type="email" autoComplete="username" readOnly={fixedEmail !== undefined} {...registration} />
    </FormField>
  );
}
