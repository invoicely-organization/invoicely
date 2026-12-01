// INV-92 "Банковите сметки на фирмата": the contract of the bank accounts and the IBAN rules the web and the api share
// (К2, К3, К5, К6, К7, К9, К11, К13, К15). The IBANs are the made-up ones of the task, with a right check sum (Agent
// notes: "Само измислени IBAN-и с вярна контролна сума"), except the one of К2 with one digit changed.
import { describe, expect, test } from 'vitest';
import {
  bankAccountSchema,
  createBankAccount,
  createBankAccountSchema,
  listBankAccounts,
  removeBankAccount,
  updateBankAccount,
  updateBankAccountSchema,
} from './bank-accounts.ts';
import { ERROR_STATUS, fieldErrorsOf } from './errors.ts';
import { BG_BANKS, bankNameOfIban, bgBankCodeOf, isValidIban, normalizeIban } from './iban.ts';
import { routes } from './routes.ts';
import { successStatus } from './route.ts';

const DSK = 'BG21STSA93000012345678'; // К3, К4, К5
const DSK_ONE_DIGIT_CHANGED = 'BG21STSA93000012345679'; // К2
const UNICREDIT = 'BG44UNCR70001512345678'; // К5 (USD)
const GERMAN = 'DE89370400440532013000'; // К11
const UNKNOWN_BANK = 'BG50XXXX12340012345678'; // К11

function firstError(input: unknown) {
  const parsed = createBankAccountSchema.safeParse(input);
  if (parsed.success) return null;
  return fieldErrorsOf(createBankAccountSchema, parsed.error.issues, input);
}

describe('К2: an IBAN with one digit changed is refused', () => {
  test('К2: BG21STSA93000012345679 fails the check of ISO 13616 (mod 97)', () => {
    expect(isValidIban(DSK_ONE_DIGIT_CHANGED)).toBe(false);
  });

  test('К2: the body says „Невалиден IBAN“ under the field iban', () => {
    expect(firstError({ iban: DSK_ONE_DIGIT_CHANGED, bankName: 'Банка ДСК' })).toEqual([
      { path: 'iban', code: 'INVALID_IBAN', message: 'Невалиден IBAN' },
    ]);
  });

  test('К2: a wrong length or a wrong form of a Bulgarian IBAN is refused too', () => {
    expect(isValidIban('BG21STSA9300001234567')).toBe(false); // 21 characters
    expect(isValidIban('BG2')).toBe(false);
    expect(isValidIban('')).toBe(false);
  });
});

describe('К3: the bank comes from the code of the bank in the IBAN, the currency is EUR', () => {
  test('К3: BG21STSA93000012345678 is valid and its bank is „Банка ДСК“ (the code STSA)', () => {
    expect(isValidIban(DSK)).toBe(true);
    expect(bgBankCodeOf(DSK)).toBe('STSA');
    expect(bankNameOfIban(DSK)).toBe('Банка ДСК');
  });

  test('К3: typed with spaces and small letters („bg21 stsa 9300 0012 3456 78“) it gives the same', () => {
    const typed = 'bg21 stsa 9300 0012 3456 78';
    expect(normalizeIban(typed)).toBe(DSK);
    expect(bankNameOfIban(normalizeIban(typed))).toBe('Банка ДСК');
    const parsed = createBankAccountSchema.parse({ iban: typed, bankName: 'Банка ДСК' });
    expect(parsed.iban).toBe(DSK); // kept without spaces, in capitals (Agent notes)
  });

  test('К3: the currency is EUR when none is given', () => {
    expect(createBankAccountSchema.parse({ iban: DSK, bankName: 'Банка ДСК' }).currency).toBe('EUR');
  });

  test('К5: BG44UNCR70001512345678 is valid and its bank is „УниКредит Булбанк“', () => {
    expect(isValidIban(UNICREDIT)).toBe(true);
    expect(bankNameOfIban(UNICREDIT)).toBe('УниКредит Булбанк');
    expect(createBankAccountSchema.parse({ iban: UNICREDIT, bankName: 'УниКредит Булбанк', currency: 'USD' }).currency).toBe('USD');
  });

  test('К3: every code of the table is four capital letters and every name is filled', () => {
    for (const [code, name] of Object.entries(BG_BANKS)) {
      expect(code).toMatch(/^[A-Z]{4}$/);
      expect(name.trim()).not.toBe('');
    }
  });
});

describe('К11: a foreign IBAN or an unknown code of a bank passes, and the bank is typed by hand', () => {
  test('К11: DE89370400440532013000 passes the check and gives no bank', () => {
    expect(isValidIban(GERMAN)).toBe(true);
    expect(bgBankCodeOf(GERMAN)).toBeNull();
    expect(bankNameOfIban(GERMAN)).toBeNull();
  });

  test('К11: BG50XXXX12340012345678 passes the check and gives no bank (the code XXXX is not in the register)', () => {
    expect(isValidIban(UNKNOWN_BANK)).toBe(true);
    expect(bgBankCodeOf(UNKNOWN_BANK)).toBe('XXXX');
    expect(bankNameOfIban(UNKNOWN_BANK)).toBeNull();
  });

  test('К11: an empty „Банка“ is „Задължително поле“', () => {
    expect(firstError({ iban: GERMAN, bankName: '' })).toEqual([
      { path: 'bankName', code: 'REQUIRED', message: 'Задължително поле' },
    ]);
    expect(firstError({ iban: GERMAN, bankName: '   ' })).toEqual([
      { path: 'bankName', code: 'REQUIRED', message: 'Задължително поле' },
    ]);
  });

  test('К11: an empty IBAN is „Задължително поле“ too', () => {
    expect(firstError({ iban: '', bankName: 'Банка ДСК' })).toEqual([
      { path: 'iban', code: 'REQUIRED', message: 'Задължително поле' },
    ]);
  });
});

describe('the routes of the bank accounts in the registry (ADR-002 §9: /companies/{companyId}/bank-accounts)', () => {
  test('К15: every route is under the company and may answer 403 FORBIDDEN', () => {
    for (const route of [listBankAccounts, createBankAccount, updateBankAccount, removeBankAccount]) {
      expect(route.path.startsWith('/companies/{companyId}/bank-accounts')).toBe(true);
      expect(route.errors).toContain('FORBIDDEN');
      expect(route.module).toBe('companies'); // ADR-011: the bank accounts are of module companies
      expect(routes).toContain(route);
    }
  });

  test('К13: the creation asks for the Idempotency-Key; the list answers 200, the creation 201, „Махни“ 204', () => {
    expect(createBankAccount.idempotencyKey).toBe(true);
    expect(successStatus(listBankAccounts)).toBe(200);
    expect(successStatus(createBankAccount)).toBe(201);
    expect(successStatus(removeBankAccount)).toBe(204);
    expect(removeBankAccount.response.safeParse(undefined).success).toBe(true);
  });

  test('К7: an IBAN already in the company is 409 BANK_ACCOUNT_EXISTS', () => {
    expect(createBankAccount.errors).toContain('BANK_ACCOUNT_EXISTS');
    expect(ERROR_STATUS.BANK_ACCOUNT_EXISTS).toBe(409);
  });

  test('К9: a PATCH may carry the IBAN and the currency, and another value is 422 BANK_ACCOUNT_FIELD_LOCKED', () => {
    const body = updateBankAccountSchema.parse({ version: 1, iban: 'bg44 uncr 7000 1512 3456 78', currency: 'usd' });
    expect(body).toMatchObject({ iban: UNICREDIT, currency: 'USD' });
    expect(updateBankAccount.errors).toContain('BANK_ACCOUNT_FIELD_LOCKED');
    expect(ERROR_STATUS.BANK_ACCOUNT_FIELD_LOCKED).toBe(422);
  });

  test('К14: a PATCH carries the version, and an old one is 409 VERSION_CONFLICT', () => {
    expect(updateBankAccountSchema.safeParse({ bankName: 'Банка ДСК' }).success).toBe(false);
    expect(updateBankAccount.errors).toContain('VERSION_CONFLICT');
  });

  test('К6: „Направи по подразбиране“ is isDefault true; false is refused (the default is moved, never removed)', () => {
    expect(updateBankAccountSchema.parse({ version: 2, isDefault: true }).isDefault).toBe(true);
    expect(updateBankAccountSchema.safeParse({ version: 2, isDefault: false }).success).toBe(false);
  });

  test('К20: an account in an answer has the IBAN, the bank, the currency and the default', () => {
    const account = {
      id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e20',
      iban: DSK,
      bankCode: 'STSA',
      bankName: 'Банка ДСК',
      currency: 'EUR',
      isDefault: true,
      chartAccountId: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e21',
      version: 1,
      createdAt: '2026-11-30T08:00:00.000Z',
      updatedAt: '2026-11-30T08:00:00.000Z',
      updatedBy: { id: '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d9e01', fullName: 'Мария Тестова' },
    };
    expect(bankAccountSchema.safeParse(account).success).toBe(true);
    expect(bankAccountSchema.safeParse({ ...account, bankCode: null }).success).toBe(true);
    expect(bankAccountSchema.safeParse({ ...account, currency: 'BGN' }).success).toBe(false); // no lev
  });
});
