// INV-219 "Издавам фактура: от „Нова фактура“ до PDF": helpers for the scenarios of „Продажби“, „Нова фактура“ and the
// issued invoice in a real browser against the local stack. The texts are those of the task (К1–К14) and of its
// approved sketches.
//
// What the scenarios assume of the pages: „Продажби“ is at /c/{companyId}/sales with a table named „Фактури“; „Нова
// фактура“ at /c/{companyId}/sales/invoices/new, a draft at .../invoices/{id}/edit and an issued invoice at
// .../invoices/{id}; „Контрагент“ and „Продукт или услуга“ are comboboxes with suggestions; every line is a group „Ред
// N“; the sums are a region „Общо“; the question of „Издай“ stands in place of the buttons, a group named by it, no
// dialog (INV-226 К17, К19).
import { expect, type Locator, type Page } from '@playwright/test';
import { main } from './counterparty-screens';
import { web } from './env';
import type { LoginCredentials } from './kantora';
import { logIn, loggedIn } from './test';

export const S = {
  nav: 'Продажби',
  title: 'Продажби',
  table: 'Фактури',
  empty: 'Още няма фактури. Издай първата с „Нова фактура“.', // К1
  newInvoice: 'Нова фактура', // К1
  numbering: 'Номерация',
  counterparty: 'Контрагент',
  changeDetails: 'Промени дати, валута, сметка, бележка',
  issueDate: 'Дата на издаване',
  taxEventDate: 'Дата на данъчното събитие',
  addLine: 'Добави ред',
  line: (n: number) => `Ред ${n}`,
  product: 'Продукт или услуга', // INV-226 К9
  number: 'Фактура №', // INV-226 К12
  quantity: 'Количество',
  unitPrice: 'Единична цена',
  totals: 'Общо',
  saveDraft: 'Запази чернова', // К4
  draft: 'чернова', // К4
  issue: 'Издай',
  question: (number: string, name: string, sum: string) => `Да издам ли фактура № ${number} на ${name} за ${sum}?`, // К5
  noChange: 'После не се променя.', // К5
  invoiceTitle: (number: string) => `Фактура № ${number}`, // К5
  issued: 'издадена', // К5
  issuedToast: (number: string) => `Фактура ${number} е издадена`, // К5
  downloadPdf: 'Свали PDF', // К6
} as const;

export const salesUrl = (companyId: string): string => web(`/c/${companyId}/sales`);
export const newInvoiceUrl = (companyId: string): string => web(`/c/${companyId}/sales/invoices/new`);
export const editUrl = (companyId: string, id: string): string => web(`/c/${companyId}/sales/invoices/${id}/edit`);
export const invoiceUrl = (companyId: string, id: string): string => web(`/c/${companyId}/sales/invoices/${id}`);
export const EDIT_PATH = /\/sales\/invoices\/([0-9a-f-]{36})\/edit$/;
export const INVOICE_PATH = /\/sales\/invoices\/([0-9a-f-]{36})$/;

export const heading = (page: Page, name: string): Locator => main(page).getByRole('heading', { level: 1, name, exact: true });
// The title of an issued invoice: its number, with the badge of its status after it.
export const invoiceHeading = (page: Page, number: string): Locator => main(page).getByRole('heading', { level: 1, name: new RegExp(`^${S.invoiceTitle(number)}`) });
export const invoiceRows = (page: Page): Locator => main(page).getByRole('table', { name: S.table }).locator('tbody tr');
export const totalRow = (page: Page): Locator => main(page).getByRole('table', { name: S.table }).locator('tfoot tr');
export const lineOf = (page: Page, n: number): Locator => main(page).getByRole('group', { name: S.line(n), exact: true });
export const totals = (page: Page): Locator => main(page).getByRole('region', { name: S.totals, exact: true });
export const button = (page: Page, name: string): Locator => main(page).getByRole('button', { name, exact: true });
export const dateBox = (page: Page, name: string): Locator => main(page).getByRole('textbox', { name, exact: true });
// The question of „Издай“ (INV-226 К17): a group named by the question, at the end of the form.
export const issueQuestion = (page: Page): Locator => main(page).getByRole('group', { name: /^Да издам ли фактура № / });
export const numberBox = (page: Page): Locator => main(page).getByRole('textbox', { name: S.number, exact: true });

// The login page, then the account is in: a page of the app can be opened by its address after this.
export async function logInAs(page: Page, account: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, account);
  await expect(loggedIn(page)).toBeVisible();
}

// The text of a row of a table, its cells joined with " · ".
export async function rowText(row: Locator): Promise<string> {
  const cells = await row.locator('th, td').allInnerTexts();
  return cells.map((cell) => cell.replace(/\s+/g, ' ').trim()).filter((cell) => cell !== '').join(' · ');
}

export async function chooseCounterparty(page: Page, typed: string, name: string): Promise<void> {
  const field = main(page).getByRole('combobox', { name: S.counterparty, exact: true });
  await field.fill(typed);
  await page.getByRole('option', { name: new RegExp(`^${name}`) }).click();
}

// Line n, after „Добави ред“ when n > 1 („Нова фактура“ opens with one empty line, INV-227 К7), then the product by its
// name; the line takes its description, unit and price from it.
export async function addLine(page: Page, n: number, typed: string, product: string | RegExp, quantity: string, unitPrice?: string): Promise<void> {
  if (n > 1) await button(page, S.addLine).click();
  const line = lineOf(page, n);
  await line.getByRole('combobox', { name: S.product, exact: true }).fill(typed);
  await page.getByRole('option', { name: product }).click();
  await line.getByRole('textbox', { name: S.quantity, exact: true }).fill(quantity);
  if (unitPrice !== undefined) await line.getByRole('textbox', { name: S.unitPrice, exact: true }).fill(unitPrice);
}

// The details of the form (the dates, the bank account, the note) are open after this.
export async function openDetails(page: Page): Promise<void> {
  const change = button(page, S.changeDetails);
  if (await change.isVisible()) await change.click();
  await expect(dateBox(page, S.issueDate)).toBeVisible();
}

export async function setDate(page: Page, name: string, value: string): Promise<void> {
  await dateBox(page, name).fill(value);
  await dateBox(page, name).blur();
}

// „Издай“ of the form, then „Издай“ of the question.
export async function issueAndConfirm(page: Page): Promise<void> {
  await button(page, S.issue).click();
  await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click();
}
