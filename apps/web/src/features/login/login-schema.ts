import { z } from 'zod';
import { t } from '../../i18n/t';

// К4: an empty field is "Задължително поле"; an email that is not an email (for example without "@") is "Невалиден
// имейл". The first failing check of a field is the one shown.
export const loginSchema = z.object({
  email: z.string().trim().min(1, { error: t('login.required') }).email({ error: t('login.invalidEmail') }),
  password: z.string().min(1, { error: t('login.required') }),
});

export type LoginValues = z.input<typeof loginSchema>;
