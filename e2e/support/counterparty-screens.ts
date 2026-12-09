// INV-223 "Добавям контрагент: от ЕИК до картата му": helpers for the scenarios of the three pages of the counterparties
// (the list, „Нов контрагент“, the card) in a real browser against the local stack. The texts are those of the task and
// of its approved sketches; the made-up data is the one of the doc "Регресионни сценарии (E2E): M2" („Данните“).
//
// What the scenarios assume of the pages: they are under /c/{companyId}/counterparties (the list, with `?q=`), `/new`
// and `/{counterpartyId}`; every field is a textbox named by its label; the type is a group „Вид“ of buttons on „Нов
// контрагент“; „Държава“ is a combobox with suggestions; the list is a table named „Контрагенти“.
import { expect, type Locator, type Page } from '@playwright/test';
import { accessToken } from './registration';
import { createCompany, FIRMA_A, FIRMA_B } from './companies';
import { web } from './env';
import type { Kantora, KantoraOptions } from './kantora';
import { logIn, loggedIn } from './test';

export const K = {
  nav: 'Меню на фирмата',
  more: 'Още',
  title: 'Контрагенти',
  add: 'Добави контрагент',
  empty: 'Още няма контрагенти. Добави първия: името идва от VIES по ЕИК.', // К1
  search: 'Търси контрагент', // К2
  noMatch: 'Няма контрагенти по търсенето', // К2
  newTitle: 'Нов контрагент', // К3
  eik: 'ЕИК',
  eikHint: 'Името, ДДС номерът и адресът идват от VIES.', // К3; INV-227 К5
  notBg: 'Не е българска фирма', // К3
  save: 'Запиши',
  fromVies: 'от VIES', // К4
  addressFromVies: 'Адрес за фактурата, от VIES · можеш да го промениш', // INV-227 К13
  change: 'Промени вид, име, латиница, сметки', // К4
  changeOnCard: 'Промени латиница, сметки, свързано лице', // К11
  added: (name: string) => `${name} е добавен.`, // К8
  invalidEik: 'Невалиден ЕИК', // К5
  viesNoData: 'Няма данни във VIES, въведи ги на ръка', // К5
  type: 'Вид',
  euCompany: 'Фирма от ЕС',
  person: 'Физическо лице',
  country: 'Държава',
  vatNumber: 'ДДС номер',
  name: 'Име',
  street: 'Улица',
  streetNumber: '№',
  city: 'Град',
  postalCode: 'Пощенски код',
  iban: 'IBAN',
  addIban: 'Добави IBAN',
  invalidIban: 'Невалиден IBAN', // К10
  ibanTwice: 'Тази сметка вече е добавена', // К10
  exists: 'Контрагентът вече съществува', // К9
  check: 'Провери във VIES', // К11
  valid: 'Валиден във VIES на', // К11
  invalid: 'Невалиден във VIES на', // К11
  viesRetry: 'VIES не отговаря, опитай пак', // К11
  saved: 'Промените са записани.', // К12
  notYours: 'Твоите промени не са записани.', // К12
  noAccess: 'Нямаш достъп до тази фирма', // К13
  vatPrefix: (prefix: string) => `ДДС номерът трябва да започва с ${prefix}`, // INV-147 К6
} as const;

export const listUrl = (companyId: string, query = ''): string => web(`/c/${companyId}/counterparties${query}`);
export const newUrl = (companyId: string): string => web(`/c/${companyId}/counterparties/new`);
export const cardUrl = (companyId: string, id: string): string => web(`/c/${companyId}/counterparties/${id}`);
export const CARD_PATH = /\/c\/[0-9a-f-]{36}\/counterparties\/[0-9a-f-]{36}$/;

export const main = (page: Page): Locator => page.getByRole('main');
export const title = (page: Page, name: string): Locator => main(page).getByRole('heading', { level: 1, name, exact: true });
export const box = (page: Page, label: string): Locator => main(page).getByRole('textbox', { name: label, exact: true });
export const saveButton = (page: Page): Locator => main(page).getByRole('button', { name: K.save, exact: true });
export const addLink = (page: Page): Locator => main(page).getByRole('link', { name: K.add, exact: true });
export const listRows = (page: Page): Locator => main(page).getByRole('table', { name: K.title }).locator('tbody tr');
export const rowOf = (page: Page, name: string): Locator => listRows(page).filter({ hasText: name });
export const searchBox = (page: Page): Locator => main(page).getByRole('searchbox', { name: K.search, exact: true });
export const kind = (page: Page, name: string): Locator => main(page).getByRole('group', { name: K.type, exact: true }).getByRole('button', { name, exact: true });

// Мария Тестова of „Кантора Продажби“ (the doc, „Данните“), as the fixture `kantora` takes her.
export const MARIA_PRODAZHBI = { name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' } as const;

// The seed „Кантора Продажби“, празна (the doc, „Данните“): Мария Тестова with Фирма А ЕООД and Фирма Б ООД, no
// counterparties; logged in. The bank accounts of the seed are not needed by the scenarios of the counterparties.
export async function kantoraProdazhbi(page: Page, kantora: (o?: KantoraOptions) => Promise<Kantora>) {
  const maria = await kantora(MARIA_PRODAZHBI);
  const token = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(token, maria.workspaceId, FIRMA_A);
  await createCompany(token, maria.workspaceId, FIRMA_B);
  await page.goto(web('/'));
  await logIn(page, maria);
  await expect(loggedIn(page)).toBeVisible();
  return { maria, token, firmaA };
}

// „Още“, then a row of its panel, „Контрагенти“ (the task, К1) unless another is named: the page of that row opens.
export async function openFromMore(page: Page, row: string = K.title): Promise<void> {
  await page.getByRole('banner').getByRole('navigation', { name: K.nav }).getByRole('button', { name: K.more, exact: true }).click();
  await page.getByRole('dialog', { name: K.more }).getByRole('link', { name: new RegExp(`^${row}`) }).click();
  await expect(title(page, row)).toBeVisible();
}

export async function openNew(page: Page): Promise<void> {
  await addLink(page).click();
  await expect(title(page, K.newTitle)).toBeVisible();
}

export async function fillAddress(page: Page, a: { street: string; streetNumber: string; city: string; postalCode: string }): Promise<void> {
  await box(page, K.street).fill(a.street);
  await box(page, K.streetNumber).fill(a.streetNumber);
  await box(page, K.city).fill(a.city);
  await box(page, K.postalCode).fill(a.postalCode);
}

// „Държава“: type a part of the name and take the suggestion.
export async function chooseCountry(page: Page, typed: string, name: string): Promise<void> {
  await main(page).getByRole('combobox', { name: K.country, exact: true }).fill(typed);
  await page.getByRole('option', { name, exact: true }).click();
}

export async function addIban(page: Page, iban: string): Promise<void> {
  await box(page, K.iban).fill(iban);
  await main(page).getByRole('button', { name: K.addIban, exact: true }).click();
}

// The id of the counterparty whose card is open.
export function counterpartyIdFromUrl(url: string): string {
  const id = new URL(url).pathname.split('/').pop() ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error(`not the address of a card: ${url}`);
  return id;
}
