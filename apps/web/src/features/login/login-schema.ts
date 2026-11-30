import { z } from 'zod';
import { loginTexts } from './texts';

// К4: an empty field is "Задължително поле"; an email that is not an email (for example without "@") is "Невалиден
// имейл". The first failing check of a field is the one shown.
export const loginSchema = z.object({
  email: z.string().trim().min(1, { error: loginTexts.required }).email({ error: loginTexts.invalidEmail }),
  password: z.string().min(1, { error: loginTexts.required }),
});

export type LoginValues = z.input<typeof loginSchema>;
