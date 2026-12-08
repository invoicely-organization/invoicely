import { z } from 'zod';
import { t } from '../../i18n/t';

// INV-80, the table of the fields: the name is required and up to 200 characters (it becomes the name of the
// workspace); the email is a valid email; the password has at least 8 characters. К2: the first failing check of a
// field is the one shown under it.
export const registrationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: t('registration.required') })
    .max(200, { error: t('registration.max200') }),
  email: z.string().trim().min(1, { error: t('registration.required') }).email({ error: t('registration.invalidEmail') }),
  password: z.string().min(1, { error: t('registration.required') }).min(8, { error: t('registration.min8') }),
});
