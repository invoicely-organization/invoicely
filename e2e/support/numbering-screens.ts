// INV-163 "Свързване и E2E: номерация": helpers for the scenarios of the screen „Номерация“ (INV-161) in a real browser
// against the local stack. The texts are those of the task (К1–К5, К8) and of the scenario S-33 of the doc
// "Регресионни сценарии (E2E): M2".
//
// What the scenarios assume of the screen: it is at /c/{companyId}/numbering; every sequence is a region named by its
// title; the start number is a textbox „Начален номер“ with the button „Задай“; the confirmation is a dialog named by
// its first sentence.
import { expect, type Locator, type Page } from '@playwright/test';
import { web } from './env';

export const N = {
  nav: 'Меню на фирмата',
  more: 'Още',
  title: 'Номерация',
  sequences: ['Фактури и известия', 'Протоколи по чл. 117', 'Отчети за продажби'], // К1
  invoices: 'Фактури и известия',
  notSet: 'Началният номер не е зададен', // К1
  suggestion: '0000000001', // К1
  field: 'Начален номер',
  set: 'Задай',
  cancel: 'Откажи',
  invalid: 'Номерът е от 1 до 10 цифри и е по-голям от 0', // К2
  once: 'Началният номер се задава веднъж и после не се сменя.', // К3
  first: (number: string) => `Първият документ ще е ${number}.`, // К3
  next: (number: string) => `Следващ номер: ${number}`, // К3
  setOn: (date: string) => `Зададен на ${date}`, // К3
  noAccess: 'Нямаш достъп до тази фирма', // К8
  toDashboard: 'Към таблото',
} as const;

export const numberingUrl = (companyId: string): string => web(`/c/${companyId}/numbering`);

export const main = (page: Page): Locator => page.getByRole('main');
export const numberingTitle = (page: Page): Locator => main(page).getByRole('heading', { level: 1, name: N.title, exact: true });
export const sequence = (page: Page, name: string): Locator => main(page).getByRole('region', { name, exact: true });
export const startField = (row: Locator): Locator => row.getByRole('textbox', { name: N.field, exact: true });
export const setButton = (row: Locator): Locator => row.getByRole('button', { name: N.set, exact: true });
export const confirmation = (page: Page): Locator => page.getByRole('dialog', { name: N.once, exact: true });

// From the dashboard: the company, „Още“, then the row „Номерация“ of its panel (К1).
export async function openNumberingOf(page: Page, company: string): Promise<void> {
  await main(page).getByRole('link', { name: company }).first().click();
  await page.getByRole('banner').getByRole('navigation', { name: N.nav }).getByRole('button', { name: N.more, exact: true }).click();
  await page.getByRole('dialog', { name: N.more }).getByRole('link', { name: new RegExp(`^${N.title}`) }).click();
  await expect(numberingTitle(page)).toBeVisible();
  await expect(main(page).getByText(company, { exact: true })).toBeVisible(); // the line under the title
}

// Every sequence of the open screen is without a start number, with the suggestion in its field (К1, К5).
export async function expectNoneSet(page: Page): Promise<void> {
  await expect(main(page).getByRole('region')).toHaveCount(N.sequences.length);
  for (const name of N.sequences) {
    const row = sequence(page, name);
    await expect(row.getByText(N.notSet, { exact: true })).toBeVisible();
    await expect(startField(row)).toHaveValue(N.suggestion);
  }
}
