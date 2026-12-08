// INV-224 "Добавям продукт или услуга: от „Добави“ до реда в списъка": helpers for the scenarios of the page „Продукти и
// услуги“ and its dialog in a real browser against the local stack. The texts are those of the task and of its approved
// sketches; the seed and the frame of a page (`kantoraProdazhbi`, `main`, `title`, `openFromMore`) are the ones of
// support/counterparty-screens.ts.
//
// What the scenarios assume of the page: it is at /c/{companyId}/products (with `?q=`); the list is a table named
// „Продукти и услуги“; the dialog has role "dialog" and is named by its title; every field is a textbox named by its
// label; „Вид“ is a group of buttons; „Мерна единица“ is a combobox whose choices are options.
import { expect, type Locator, type Page } from '@playwright/test';
import { web } from './env';
import { main } from './counterparty-screens';

export const P = {
  title: 'Продукти и услуги',
  add: 'Добави', // К1
  empty: 'Още няма продукти и услуги. Добави първия, за да го избираш в редовете на фактурата.', // К1
  change: 'Промени', // К2
  stop: 'Спри', // К2
  start: 'Пусни', // К9
  stopped: 'спрян', // К9
  search: 'Търси продукт или услуга', // К3
  noMatch: 'Няма продукти и услуги по търсенето', // К3
  dialog: 'Нов продукт или услуга', // К4
  name: 'Име',
  price: 'Цена без ДДС',
  changeDetails: 'Промени вид, код, мярка', // К4
  hideDetails: 'Скрий детайлите', // К5
  kind: 'Вид',
  service: 'Услуга',
  goods: 'Стока',
  code: 'Код',
  unit: 'Мерна единица',
  cn8: 'Код по КН',
  save: 'Запиши',
  cancel: 'Откажи',
  required: 'Задължително поле', // К6
  cn8Wrong: 'Кодът по КН е 8 цифри', // К6
  codeExists: (code: string) => `Вече има продукт с код ${code}`, // К6
  added: (name: string) => `Добавено: ${name}`, // К7
  saved: (name: string) => `Записано: ${name}`, // К8
  notSaved: 'Твоите промени не са записани.', // К8
  stoppedToast: (name: string) => `Спрян: ${name}`, // К9
  startedToast: (name: string) => `Пуснат: ${name}`, // К9
  noAccess: 'Нямаш достъп до тази фирма', // К11
} as const;

export const productsUrl = (companyId: string, query = ''): string => web(`/c/${companyId}/products${query}`);

export const addButton = (page: Page): Locator => main(page).getByRole('button', { name: P.add, exact: true });
export const productRows = (page: Page): Locator => main(page).getByRole('table', { name: P.title }).locator('tbody tr');
export const productRow = (page: Page, name: string): Locator => productRows(page).filter({ hasText: name });
export const productSearch = (page: Page): Locator => main(page).getByRole('searchbox', { name: P.search, exact: true });
export const rowAction = (page: Page, product: string, action: string): Locator =>
  productRow(page, product).getByRole('button', { name: action, exact: true });

// A row as the criteria write it, „1 · Консултантски услуги · услуга · час · 100,00 €“: its cells before the actions,
// with plain spaces for the no-break ones.
export async function rowText(row: Locator): Promise<string> {
  const cells = await row.locator('td').allInnerTexts();
  return cells.slice(0, 5).map((cell) => cell.replaceAll(' ', ' ').trim()).join(' · ');
}

export async function rowTexts(page: Page): Promise<string[]> {
  const rows = await productRows(page).all();
  return Promise.all(rows.map(rowText));
}

export const dialog = (page: Page): Locator => page.getByRole('dialog');
export const dialogBox = (page: Page, label: string): Locator => dialog(page).getByRole('textbox', { name: label, exact: true });
export const dialogButton = (page: Page, name: string): Locator => dialog(page).getByRole('button', { name, exact: true });
export const unitField = (page: Page): Locator => dialog(page).getByRole('combobox', { name: P.unit, exact: true });
// The collapsed line of the dialog: „вид услуга · код 3 · мярка час“ with its link.
export const summary = (page: Page): Locator =>
  dialog(page).getByRole('group').filter({ has: page.getByRole('button', { name: P.changeDetails, exact: true }) });

// „Добави“: the dialog „Нов продукт или услуга“ with its two fields.
export async function openNewProduct(page: Page): Promise<void> {
  await addButton(page).click();
  await expect(page.getByRole('dialog', { name: P.dialog })).toBeVisible();
  await expect(dialogBox(page, P.name)).toBeVisible();
}

export async function openDetails(page: Page): Promise<void> {
  await dialogButton(page, P.changeDetails).click();
  await expect(dialog(page).getByRole('group', { name: P.kind, exact: true })).toBeVisible();
}

export async function chooseUnit(page: Page, shortName: string): Promise<void> {
  await unitField(page).click();
  await page.getByRole('option', { name: shortName, exact: true }).click();
}
