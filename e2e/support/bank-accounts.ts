// INV-92 "Банковите сметки на фирмата": helpers for its tests and the scenarios S-09, S-06 step 4 and S-18 step 4.
// Texts exactly as in the task (К1–К21). The IBANs are the made-up ones of the task, with a right check sum.
//
// Contract these tests assume (ADR-002 §8, §9; ADR-003 §3; packages/shared/src/api/bank-accounts.ts):
// - GET /api/v1/companies/{companyId}/bank-accounts -> 200 { items: [{ id, iban, bankCode, bankName, currency,
//   isDefault, chartAccountId, version, createdAt, updatedAt, updatedBy }], nextCursor: null }, the oldest first;
//   403 without access.
// - POST the same address with Idempotency-Key and { iban, bankName, currency? } -> 201 with the account; an IBAN of the
//   company -> 409 BANK_ACCOUNT_EXISTS.
// - PATCH .../{bankAccountId} with { version, bankName?, isDefault?: true } -> 200; another IBAN or currency -> 422
//   BANK_ACCOUNT_FIELD_LOCKED; an old version -> 409 VERSION_CONFLICT with details.current.
// - DELETE .../{bankAccountId} -> 204.
// - Tables app.bank_accounts (company_id, iban, currency, chart_account_id, bank_code, bank_name, is_default) and
//   app.chart_accounts (code, name, parent_id, account_type, nap_account_code).
// - The screen: the section „Банкови сметки“ of the card /c/{companyId} (a region named by its heading), the dialog
//   „Нова банкова сметка“ / „Банкова сметка“ with the fields „IBAN“, „Банка“ (text fields) and „Валута“ (a combobox).
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { query } from './db';
import { call, type Answer } from './companies';

export const IBAN = {
  dsk: 'BG21STSA93000012345678', // К3, К4, К5
  dskTyped: 'bg21 stsa 9300 0012 3456 78', // К3
  dskOneDigitChanged: 'BG21STSA93000012345679', // К2
  unicredit: 'BG44UNCR70001512345678', // К5 (USD)
  german: 'DE89370400440532013000', // К11
  unknownBank: 'BG50XXXX12340012345678', // К11
} as const;

export const B = {
  section: 'Банкови сметки', // К18
  cardData: 'Данни на фирмата', // the section of the card with „Банкови сметки“ (INV-83, К18)
  empty: 'Още няма банкови сметки', // К1
  add: 'Добави сметка', // К1, К18
  newTitle: 'Нова банкова сметка', // К19
  editTitle: 'Банкова сметка', // К20
  iban: 'IBAN',
  bank: 'Банка',
  currency: 'Валута',
  save: 'Запиши',
  cancel: 'Отказ',
  invalidIban: 'Невалиден IBAN', // К2
  required: 'Задължително поле', // К11
  exists: 'Тази сметка вече е добавена', // К7
  isDefault: 'по подразбиране', // К4, К20
  edit: 'Промени', // К20
  makeDefault: 'Направи по подразбиране', // К20
  remove: 'Махни', // К20
  dsk: 'Банка ДСК', // К3
  unicredit: 'УниКредит Булбанк', // К5
  grouped: (iban: string) => iban.replace(/(.{4})/g, '$1 ').trim(), // К20: „BG21 STSA 9300 0012 3456 78“
  short: (iban: string) => `${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)}`, // К10, К21
  subtitle: (bank: string, currency: string) => `${bank} · ${currency}`, // К20
  // К10: „Да махна ли сметката BG21 STSA …5678? Подсметката ѝ в сметкоплана също се маха.“: the question is the title
  // of the confirmation, the consequence the line under it.
  confirm: (iban: string) => `Да махна ли сметката ${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)}?`,
  confirmDetail: 'Подсметката ѝ в сметкоплана също се маха.',
  added: (iban: string) => `Сметката ${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)} е добавена.`, // К21
  saved: 'Промените са записани.', // К21
  nowDefault: (iban: string) => `${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)} е сметката по подразбиране.`, // К21
  removed: (iban: string) => `Сметката ${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)} е махната.`, // К21
  conflict: (who: string) => new RegExp(`^Сметката е променена от ${who} в \\d{2}:\\d{2}\\. Твоите промени не са записани\\.$`), // К14
  subaccount: (bank: string, iban: string) => `${bank} …${iban.slice(-4)}`, // К5: „Банка ДСК …5678“
} as const;

// The api ---------------------------------------------------------------------------------------------------------

export const bankAccountsPath = (companyId: string): string => `/companies/${companyId}/bank-accounts`;
const onePath = (companyId: string, id: string): string => `${bankAccountsPath(companyId)}/${id}`;

export interface BankAccountAnswer {
  id: string;
  iban: string;
  bankCode: string | null;
  bankName: string;
  currency: string;
  isDefault: boolean;
  chartAccountId: string;
  version: number;
}

export async function postBankAccount(
  token: string, companyId: string, body: Record<string, unknown>, key: string = randomUUID(),
): Promise<Answer> {
  return call(token, 'POST', bankAccountsPath(companyId), body, { 'Idempotency-Key': key });
}

export async function createBankAccount(
  token: string, companyId: string, body: { iban: string; bankName: string; currency?: string },
): Promise<BankAccountAnswer> {
  const r = await postBankAccount(token, companyId, body);
  if (r.status !== 201) throw new Error(`creating ${body.iban}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body as BankAccountAnswer;
}

export async function listBankAccounts(token: string, companyId: string): Promise<BankAccountAnswer[]> {
  const r = await call(token, 'GET', bankAccountsPath(companyId));
  expect(r.status).toBe(200);
  return (r.body as { items: BankAccountAnswer[] }).items;
}

export async function patchBankAccount(token: string, companyId: string, id: string, body: Record<string, unknown>): Promise<Answer> {
  return call(token, 'PATCH', onePath(companyId, id), body);
}

export async function deleteBankAccount(token: string, companyId: string, id: string): Promise<Answer> {
  return call(token, 'DELETE', onePath(companyId, id));
}

// The database ----------------------------------------------------------------------------------------------------

export interface BankAccountRow {
  id: string;
  iban: string;
  currency: string;
  bankCode: string | null;
  bankName: string;
  isDefault: boolean;
  chartAccountId: string;
}

export async function bankAccountsOf(companyId: string): Promise<BankAccountRow[]> {
  return query<BankAccountRow>(
    `select id::text as id, iban, currency, bank_code as "bankCode", bank_name as "bankName", is_default as "isDefault",
            chart_account_id::text as "chartAccountId"
       from app.bank_accounts where company_id = $1 order by created_at, id`,
    [companyId],
  );
}

export interface SubaccountRow {
  id: string;
  code: string;
  name: string;
  parentCode: string | null;
  accountType: string;
  napAccountCode: string | null;
  analytics: string;
}

// The accounts of the chart under 503 and 504: the sub-accounts of the bank accounts.
export async function subaccountsOf(companyId: string): Promise<SubaccountRow[]> {
  return query<SubaccountRow>(
    `select a.id::text as id, a.code, a.name, p.code as "parentCode", a.account_type as "accountType",
            a.nap_account_code as "napAccountCode", a.analytics
       from app.chart_accounts a join app.chart_accounts p on p.id = a.parent_id
      where a.company_id = $1 and p.code in ('503', '504') order by a.code`,
    [companyId],
  );
}

// The screen ------------------------------------------------------------------------------------------------------

export function section(page: Page): Locator {
  return page.getByRole('region', { name: B.section, exact: true });
}

export function dialog(page: Page, title: string = B.newTitle): Locator {
  return page.getByRole('dialog', { name: title, exact: true });
}

export function field(scope: Locator, label: string): Locator {
  return scope.getByRole('textbox', { name: label, exact: true });
}

export function currencyBox(scope: Locator): Locator {
  return scope.getByRole('combobox', { name: B.currency, exact: true });
}

// The row of an account in the section: the list item with its IBAN in groups of four (К20).
export function accountRowOf(page: Page, iban: string): Locator {
  return section(page).getByRole('listitem').filter({ hasText: B.grouped(iban) });
}

export async function openAddDialog(page: Page): Promise<Locator> {
  await section(page).getByRole('button', { name: B.add, exact: true }).click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  return d;
}

// Types the IBAN and leaves the field, as a person does before he reads what the form says about it.
export async function typeIban(d: Locator, iban: string): Promise<void> {
  const box = field(d, B.iban);
  await box.fill(iban);
  await box.blur();
}

export async function chooseCurrency(page: Page, d: Locator, currency: string): Promise<void> {
  await currencyBox(d).click();
  await page.getByRole('option', { name: currency, exact: true }).click();
  await expect(currencyBox(d)).toContainText(currency);
}

// Adds an account on the screen: „Добави сметка“, the IBAN, the bank when it is not filled, the currency, „Запиши“.
export async function addOnScreen(page: Page, iban: string, options: { bank?: string; currency?: string } = {}): Promise<void> {
  const d = await openAddDialog(page);
  await typeIban(d, iban);
  if (options.bank !== undefined) await field(d, B.bank).fill(options.bank);
  if (options.currency !== undefined) await chooseCurrency(page, d, options.currency);
  await d.getByRole('button', { name: B.save, exact: true }).click();
}
