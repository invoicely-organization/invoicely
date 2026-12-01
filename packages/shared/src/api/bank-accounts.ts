import { z } from 'zod';
import { CURRENCIES } from '../enums.ts';
import { isValidIban, normalizeIban } from './iban.ts';
import {
  REQUIRED_FIELD_MESSAGE,
  companyParamsSchema,
  listOf,
  momentSchema,
  uuidSchema,
  versionSchema,
} from './primitives.ts';
import type { ApiRoute } from './route.ts';

// The bank accounts of a company (INV-92; ADR-003 §3 `bank_accounts`; ADR-002 §9, the row "Фирми": `/bank-accounts`
// with `isDefault`). Owned by `companies` (ADR-011). A company has as many as it wants; exactly one is the default when
// it has any. Every account has its sub-account in the chart of the company: on 503 for euro, on 504 for another
// currency (ADR-012 §1). The IBAN and the currency do not change after the save; the name of the bank and the default
// do.

// The texts of the errors (INV-92 К2, К7, К11; "Задължително поле" is REQUIRED_FIELD_MESSAGE of primitives.ts).
export const INVALID_IBAN_MESSAGE = 'Невалиден IBAN';
export const BANK_ACCOUNT_EXISTS_MESSAGE = 'Тази сметка вече е добавена';
export const BANK_ACCOUNT_FIELD_LOCKED_MESSAGE = 'IBAN и валутата не се сменят след запис. Махни сметката и добави нова.';
export const BANK_NAME_MAX_LENGTH = 200;
export const BANK_NAME_TOO_LONG_MESSAGE = `Името на банката е до ${BANK_NAME_MAX_LENGTH} знака`;
export const BANK_ACCOUNT_CURRENCY_MESSAGE = 'Избери валута от списъка';

// EUR unless chosen otherwise: the euro is the currency of Bulgaria from 01.01.2026 (INV-92, the table).
export const DEFAULT_BANK_ACCOUNT_CURRENCY = 'EUR';

// "Задължително поле" for a missing field, else the message of the field.
function requiredOr(message: string) {
  return (issue: { input?: unknown }) => (issue.input === undefined ? REQUIRED_FIELD_MESSAGE : message);
}

// The IBAN as typed ("bg21 stsa 9300 0012 3456 78") is kept without spaces and in capitals, and must pass ISO 13616.
export const ibanInputSchema = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .transform(normalizeIban)
  .pipe(
    z
      .string()
      .min(1, { error: REQUIRED_FIELD_MESSAGE, abort: true })
      .refine(isValidIban, { error: INVALID_IBAN_MESSAGE, params: { code: 'INVALID_IBAN' } }),
  );

// "Банка": filled from the IBAN for BG, typed by hand otherwise, and changed later (К3, К8, К11).
export const bankNameSchema = z
  .string({ error: REQUIRED_FIELD_MESSAGE })
  .trim()
  .min(1, REQUIRED_FIELD_MESSAGE)
  .max(BANK_NAME_MAX_LENGTH, BANK_NAME_TOO_LONG_MESSAGE);

const currencyInputSchema = z.enum(CURRENCIES, { error: requiredOr(BANK_ACCOUNT_CURRENCY_MESSAGE) });

// A bank account in an answer. `iban` is without spaces and in capitals; `bankCode` is the code of the bank of a
// Bulgarian IBAN (characters 5 to 8), null for a foreign one; `chartAccountId` is its sub-account of 503 or 504.
export const bankAccountSchema = z.object({
  id: uuidSchema,
  iban: z.string(),
  bankCode: z.string().regex(/^[A-Z]{4}$/).nullable(),
  bankName: z.string(),
  currency: z.enum(CURRENCIES),
  isDefault: z.boolean(),
  chartAccountId: uuidSchema,
  version: versionSchema,
  createdAt: momentSchema,
  updatedAt: momentSchema,
  // Who made the last change and when: the "кой и кога" of a 409 VERSION_CONFLICT (ADR-001 §11; К14).
  updatedBy: z.object({ id: uuidSchema, fullName: z.string() }),
});
export type BankAccount = z.infer<typeof bankAccountSchema>;

// The body of POST /bank-accounts: the IBAN, the bank and the currency (EUR when not given).
export const createBankAccountSchema = z.object({
  iban: ibanInputSchema,
  bankName: bankNameSchema,
  currency: currencyInputSchema.default(DEFAULT_BANK_ACCOUNT_CURRENCY),
});
export type CreateBankAccountInput = z.input<typeof createBankAccountSchema>;
export type NewBankAccount = z.output<typeof createBankAccountSchema>;

// The body of PATCH /bank-accounts/{bankAccountId}: the `version` the client read (ADR-002 §8; an old one answers 409
// VERSION_CONFLICT with the account in `details.current`), a new name of the bank and `isDefault: true` ("Направи по
// подразбиране"; the default is moved, never removed, so false is refused). `iban` and `currency` are read only to
// refuse another value with 422 BANK_ACCOUNT_FIELD_LOCKED (К9); the same value changes nothing.
export const updateBankAccountSchema = z.object({
  version: versionSchema,
  bankName: bankNameSchema.optional(),
  isDefault: z.literal(true).optional(),
  iban: z.string().transform(normalizeIban).optional(),
  currency: z.string().transform((v) => v.trim().toUpperCase()).optional(),
});
export type UpdateBankAccountInput = z.input<typeof updateBankAccountSchema>;
export type BankAccountChanges = z.output<typeof updateBankAccountSchema>;

export const bankAccountParamsSchema = companyParamsSchema.extend({ bankAccountId: uuidSchema });

// The accounts of the company, the oldest first. One page.
export const listBankAccounts = {
  name: 'listBankAccounts',
  method: 'GET',
  path: '/companies/{companyId}/bank-accounts',
  module: 'companies',
  access: 'read',
  idempotencyKey: false,
  params: companyParamsSchema,
  response: listOf(bankAccountSchema),
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
} as const satisfies ApiRoute;

// The account and its sub-account in one transaction (К12); the first account of the company is the default (К4).
export const createBankAccount = {
  name: 'createBankAccount',
  method: 'POST',
  path: '/companies/{companyId}/bank-accounts',
  module: 'companies',
  access: 'write',
  idempotencyKey: true,
  params: companyParamsSchema,
  body: createBankAccountSchema,
  response: bankAccountSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'IDEMPOTENCY_KEY_REQUIRED', 'IDEMPOTENCY_KEY_REUSED', 'BANK_ACCOUNT_EXISTS'],
} as const satisfies ApiRoute;

export const updateBankAccount = {
  name: 'updateBankAccount',
  method: 'PATCH',
  path: '/companies/{companyId}/bank-accounts/{bankAccountId}',
  module: 'companies',
  access: 'write',
  idempotencyKey: false,
  params: bankAccountParamsSchema,
  body: updateBankAccountSchema,
  response: bankAccountSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'VERSION_CONFLICT', 'BANK_ACCOUNT_FIELD_LOCKED'],
} as const satisfies ApiRoute;

// "Махни": the account and its sub-account go; when it was the default, the oldest of the others becomes it (К10).
export const removeBankAccount = {
  name: 'removeBankAccount',
  method: 'DELETE',
  path: '/companies/{companyId}/bank-accounts/{bankAccountId}',
  module: 'companies',
  access: 'write',
  idempotencyKey: false,
  params: bankAccountParamsSchema,
  response: z.undefined(),
  status: 204,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN', 'NOT_FOUND'],
} as const satisfies ApiRoute;
