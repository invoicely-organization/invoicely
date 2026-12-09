// INV-227 "Нова фактура: контрагент и продукт от списък при клик, търсене по име, адрес от VIES, празен ред": the
// screens in a real browser against the local stack (the search of the api is in inv227-tarsene-po-ime-api.spec.ts).
// Data of the scenarios of M2: Фирма А ЕООД, the day of the stack is 30.11.2026; the counterparties Иван Тестов
// (физическо лице), Клиент Две ЕООД (999000120), Клиент Едно ООД (BG999000113), Kunde GmbH (DE999000138) and Йоан's
// ДСВ Технолоджис - ЕООД with the name in Latin „DCV Technologies“ (a made-up ЕИК); the products Консултантски услуги
// (час, 100,00 €), Лаптоп (бр.) and Обучение (час, 60,00 €). ЕИК 999000113 is Клиент Едно ООД in the fake VIES, with
// its address in the shape of the real VIES: „ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000“.
import type { Locator, Page } from '@playwright/test';
import { orangeButtons, seriousOrCritical } from '../support/a11y';
import { createBankAccount, IBAN } from '../support/bank-accounts';
import { createCompany, FIRMA_A } from '../support/companies';
import { createCounterparty, KUNDE, listCounterparties, PERSON } from '../support/counterparties';
import { main } from '../support/counterparty-screens';
import { isLocal } from '../support/env';
import { MARIA, salesFirm } from '../support/issued-invoices';
import type { Kantora, KantoraOptions } from '../support/kantora';
import { createProduct, listProducts, productsOfAnswer } from '../support/products';
import { accessToken } from '../support/registration';
import { button, heading, invoiceHeading, issueQuestion, lineOf, logInAs, S, salesUrl } from '../support/sales-screens';
import { expect, test } from '../support/test';

test.describe.configure({ mode: 'parallel' });
test.skip(!isLocal, 'local stack only');

type KantoraFixture = (options?: KantoraOptions) => Promise<Kantora>;

const DSV = { type: 'bg_company', name: 'ДСВ Технолоджис - ЕООД', nameLatin: 'DCV Technologies', eik: '999000152' } as const;
const OBUCHENIE = { code: '3', name: 'Обучение', kind: 'service', unitCode: 'HUR', defaultUnitPrice: '60' } as const;

// The texts of the task, as written there.
const T = {
  placeholder: 'Търси по име или ЕИК', // К1
  addCounterparty: 'Добави нов контрагент', // К1
  noCounterparty: (typed: string) => `Няма контрагент „${typed}“`, // К2
  noneSaved: 'Още няма записани контрагенти', // К4
  block: 'Нов контрагент', // К5
  types: ['Българска фирма', 'Фирма от ЕС', 'Фирма извън ЕС', 'Физическо лице'], // К5
  eikHint: 'Името, ДДС номерът и адресът идват от VIES.', // К5
  fromVies: 'от VIES', // К5
  eikVat: 'ЕИК 999000113 · ДДС BG999000113', // К5
  bgCompany: 'вид българска фирма', // К5
  noIbans: 'без банкови сметки', // К5
  cancel: 'Откажи', // К5
  linePlaceholder: 'Пиши какво продаваш', // К7
  newProduct: 'Нов продукт или услуга · влиза в „Продукти и услуги“ при издаване', // К8
  newNamed: (typed: string) => `Нов: „${typed}“ · влиза в „Продукти и услуги“ при издаване`, // К8
  noProducts: 'Още няма записани продукти и услуги', // К9
  required: 'Задължително поле', // К10
  addressFromVies: 'Адрес за фактурата, от VIES · можеш да го промениш', // К13
} as const;

// К1: the saved ones by name, each with its VAT number, else its ЕИК, and „физическо лице“ for a person.
const ALL_COUNTERPARTIES = [
  T.addCounterparty,
  'ДСВ Технолоджис - ЕООД · 999000152',
  'Иван Тестов · физическо лице',
  'Клиент Две ЕООД · 999000120',
  'Клиент Едно ООД · BG999000113',
  'Kunde GmbH · DE999000138',
];

const counterpartyBox = (page: Page): Locator => main(page).getByRole('combobox', { name: S.counterparty, exact: true });
const productBox = (line: Locator): Locator => line.getByRole('combobox', { name: S.product, exact: true });
const block = (page: Page): Locator => main(page).getByRole('region', { name: T.block, exact: true });
const blockBox = (page: Page, name: string): Locator => block(page).getByRole('textbox', { name, exact: true });
const windows = (page: Page): Locator => page.getByRole('dialog').or(page.getByRole('alertdialog'));

// The rows of the open list, in order, by what a screen reader says of them.
async function expectOptions(page: Page, names: readonly (string | RegExp)[]): Promise<void> {
  const options = page.getByRole('option');
  await expect(options).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(options.nth(i)).toHaveAccessibleName(name);
}

// К12: no window, and the one orange button of the form is „Издай“. The clicks to an issued invoice are counted as
// the approved board counts them („издадена фактура = 3 клика (с нов контрагент 4)“): the actions of the path,
// „Нова фактура“, „+ Добави нов контрагент“, „Издай“ and „Издай“ in the question. A click in a field and a choice from
// its list fill the form and are not counted, nor the branches a test walks on the way (searches, Esc, the „Издай“ of
// К10). Each counted click is marked „К12: click N“, 3 with a saved counterparty and 4 with a new one.
async function noWindowOneAction(page: Page): Promise<void> {
  await expect(windows(page)).toHaveCount(0);
  expect(await orangeButtons(main(page))).toEqual([S.issue]);
}

// Фирма А with the counterparties and products of the task (salesFirm brings Клиент Едно, Клиент Две, Консултантски
// услуги, Лаптоп and the start number 150).
async function firmWithLists(kantora: KantoraFixture) {
  const s = await salesFirm(kantora);
  for (const c of [PERSON, KUNDE, DSV]) await createCounterparty(s.token, s.companyId, c);
  await createProduct(s.token, s.companyId, OBUCHENIE);
  return s;
}

// A new firm: Фирма А ЕООД with its bank account and no counterparty, product or number yet.
async function emptyFirm(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  await createBankAccount(token, companyId, { iban: IBAN.dsk, bankName: 'Банка ДСК', currency: 'EUR' });
  return { ...k, token, companyId };
}

test('К1, К2, К3, К6, К7, К8, К10, К11, К12: контрагентът и продуктите от списък при клик, празният ред, търсене на латиница, издаване', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const s = await firmWithLists(kantora);
  await logInAs(page, s);
  await page.goto(salesUrl(s.companyId));
  await main(page).getByRole('link', { name: S.newInvoice, exact: true }).click(); // К12: click 1
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К7: формата вече има един празен ред: „Пиши какво продаваш“, 1, „бр.“', async () => {
    const line = lineOf(page, 1);
    await expect(productBox(line)).toHaveValue('');
    await expect(productBox(line)).toHaveAttribute('placeholder', T.linePlaceholder);
    await expect(line.getByRole('textbox', { name: S.quantity, exact: true })).toHaveValue('1');
    await expect(line.getByRole('combobox', { name: 'Мярка', exact: true })).toHaveText('бр.');
    await expect(lineOf(page, 2)).toHaveCount(0);
  });

  await test.step('К1: клик в празното „Контрагент“: „+ Добави нов контрагент“ и записаните под него, без да пиша', async () => {
    await expect(counterpartyBox(page)).toHaveAttribute('placeholder', T.placeholder);
    await counterpartyBox(page).click();
    await expectOptions(page, ALL_COUNTERPARTIES);
    expect(await seriousOrCritical(page)).toEqual([]);
    await noWindowOneAction(page);
  });

  await test.step('К2, К3: търсене по име, на латиница и на кирилица; „+ Добави нов контрагент“ остава първи', async () => {
    await counterpartyBox(page).fill('klient');
    await expectOptions(page, [T.addCounterparty, 'Клиент Две ЕООД · 999000120', 'Клиент Едно ООД · BG999000113']);
    await counterpartyBox(page).fill('dsv');
    await expectOptions(page, [T.addCounterparty, 'ДСВ Технолоджис - ЕООД · 999000152']);
    await counterpartyBox(page).fill('dcv'); // „DCV Technologies“, its name in Latin
    await expectOptions(page, [T.addCounterparty, 'ДСВ Технолоджис - ЕООД · 999000152']);
    await counterpartyBox(page).fill('кунде');
    await expectOptions(page, [T.addCounterparty, 'Kunde GmbH · DE999000138']);
    await counterpartyBox(page).fill('zzz');
    await expectOptions(page, [T.addCounterparty]);
    await expect(page.getByRole('status').filter({ hasText: T.noCounterparty('zzz') })).toBeVisible();
  });

  await test.step('К11: Esc затваря списъка; стрелките го отварят и минават през „+ Добави нов контрагент“; Enter го избира', async () => {
    await counterpartyBox(page).press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    await counterpartyBox(page).fill('');
    await counterpartyBox(page).press('Escape');
    await counterpartyBox(page).press('ArrowDown');
    await expectOptions(page, ALL_COUNTERPARTIES);
    await counterpartyBox(page).press('ArrowDown');
    await expect(page.getByRole('option', { name: T.addCounterparty, exact: true })).toHaveAttribute('aria-selected', 'true');
    await counterpartyBox(page).press('Enter');
    await expect(block(page)).toBeVisible();
    await expect(blockBox(page, 'ЕИК')).toBeFocused();
    await blockBox(page, 'ЕИК').press('Escape');
    await expect(block(page)).toHaveCount(0);
  });

  await test.step('К6: избирам Клиент Едно ООД; клик пак в полето: „+ Добави нов контрагент“ и всички записани', async () => {
    await counterpartyBox(page).click();
    await page.getByRole('option', { name: 'Клиент Едно ООД · BG999000113', exact: true }).click();
    await expect(counterpartyBox(page)).toHaveValue('Клиент Едно ООД');
    await expect(page.getByRole('option')).toHaveCount(0);
    await counterpartyBox(page).click();
    await expectOptions(page, ALL_COUNTERPARTIES);
    await counterpartyBox(page).press('Escape');
    await expect(counterpartyBox(page)).toHaveValue('Клиент Едно ООД');
  });

  await test.step('К8, К11: клик в реда: „+ Нов продукт или услуга“ и продуктите; „konsult“ и стрелки с Enter пълнят реда', async () => {
    const line = lineOf(page, 1);
    await productBox(line).click();
    await expectOptions(page, [T.newProduct, /^Консултантски услуги · час · 100,00\s€$/, 'Лаптоп · бр.', /^Обучение · час · 60,00\s€$/]);
    await productBox(line).fill('konsult');
    await expectOptions(page, [T.newNamed('konsult'), /^Консултантски услуги · час · 100,00\s€$/]);
    await productBox(line).press('ArrowDown');
    await productBox(line).press('ArrowDown');
    await productBox(line).press('Enter');
    await expect(productBox(line)).toHaveValue('Консултантски услуги');
    await expect(line.getByRole('combobox', { name: 'Мярка', exact: true })).toHaveText('час');
    await expect(line.getByRole('textbox', { name: S.unitPrice, exact: true })).toHaveValue('100,00');
  });

  await test.step('К7, К8: „Добави ред“, „Обуч“ намира „Обучение“, „Обучение по AI“ е нов и остава написан', async () => {
    await button(page, S.addLine).click();
    const line = lineOf(page, 2);
    await productBox(line).fill('Обуч');
    await expectOptions(page, [T.newNamed('Обуч'), /^Обучение · час · 60,00\s€$/]);
    await productBox(line).fill('Обучение по AI');
    await expectOptions(page, [T.newNamed('Обучение по AI')]);
    await page.getByRole('option', { name: T.newNamed('Обучение по AI'), exact: true }).click();
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(productBox(line)).toHaveValue('Обучение по AI');
    await line.getByRole('textbox', { name: S.unitPrice, exact: true }).fill('50');
    await button(page, S.addLine).click();
    await expect(lineOf(page, 3)).toBeVisible();
  });

  await test.step('К10, К12: непипнатият трети ред се пропуска; „Издай“ и „Издай“: фактура 0000000150 за 180,00 €', async () => {
    await noWindowOneAction(page);
    await button(page, S.issue).click(); // К12: click 2
    await expect(issueQuestion(page)).toContainText(S.question('0000000150', 'Клиент Едно ООД', '180,00 €'));
    await expect(lineOf(page, 3)).toHaveCount(0);
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click(); // К12: click 3
    await expect(invoiceHeading(page, '0000000150')).toBeVisible({ timeout: 15_000 });
    const products = productsOfAnswer(await listProducts(s.token, s.companyId)).map((p) => p.name);
    expect(products).toEqual(['Консултантски услуги', 'Лаптоп', 'Обучение', 'Обучение по AI']); // К8: the new one is in „Продукти и услуги“
  });
});

test('К4, К5, К9, К10, К12, К13: фирма без записи: празните списъци, „Нов контрагент“ само с ЕИК, адресът от VIES в полетата', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const s = await emptyFirm(kantora);
  await logInAs(page, s);
  await page.goto(salesUrl(s.companyId));
  await main(page).getByRole('link', { name: S.newInvoice, exact: true }).click(); // К12: click 1
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К4: клик в „Контрагент“: „+ Добави нов контрагент“ и „Още няма записани контрагенти“', async () => {
    await counterpartyBox(page).click();
    await expectOptions(page, [T.addCounterparty]);
    await expect(main(page).getByText(T.noneSaved, { exact: true })).toBeVisible();
    await counterpartyBox(page).press('Escape');
  });

  await test.step('К9: клик в реда: „+ Нов продукт или услуга“ и „Още няма записани продукти и услуги“', async () => {
    await productBox(lineOf(page, 1)).click();
    await expectOptions(page, [T.newProduct]);
    await expect(main(page).getByText(T.noProducts, { exact: true })).toBeVisible();
    await productBox(lineOf(page, 1)).press('Escape');
  });

  await test.step('К10: „Издай“ само с непипнатия ред: „Задължително поле“ под „Продукт или услуга“, нищо не се издава', async () => {
    await button(page, S.issue).click();
    await expect(productBox(lineOf(page, 1))).toHaveAccessibleDescription(new RegExp(T.required));
    await expect(issueQuestion(page)).toHaveCount(0);
  });

  await test.step('К5: „+ Добави нов контрагент“ при празно поле: блокът на мястото на полето, четирите вида и само ЕИК', async () => {
    await counterpartyBox(page).click();
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click(); // К12: click 2
    await expect(block(page)).toBeVisible();
    await expect(counterpartyBox(page)).toHaveCount(0); // in place of the field
    await expect(main(page).getByText(S.counterparty, { exact: true })).toBeVisible(); // its label stays
    const kinds = block(page).getByRole('group', { name: 'Вид', exact: true }).getByRole('button');
    await expect(kinds).toHaveText([...T.types]);
    await expect(kinds.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(block(page).getByRole('textbox')).toHaveCount(1);
    await expect(blockBox(page, 'ЕИК')).toBeFocused();
    await expect(block(page).getByText(T.eikHint, { exact: true })).toBeVisible();
    await noWindowOneAction(page);
  });

  await test.step('К5: „Откажи“ връща празното поле „Контрагент“', async () => {
    await block(page).getByRole('button', { name: T.cancel, exact: true }).click();
    await expect(block(page)).toHaveCount(0);
    await expect(counterpartyBox(page)).toHaveValue('');
    await expect(counterpartyBox(page)).toBeFocused();
  });

  await test.step('К5, К13: ЕИК 999000113: „Клиент Едно ООД“ от VIES, адресът в полетата и може да се промени', async () => {
    await counterpartyBox(page).click();
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    await blockBox(page, 'ЕИК').fill('999000113');
    await expect(block(page)).toContainText('Клиент Едно ООД', { timeout: 10_000 });
    await expect(block(page)).toContainText(T.fromVies);
    await expect(block(page)).toContainText(T.eikVat);
    await expect(block(page)).toContainText(T.bgCompany);
    await expect(block(page)).toContainText(T.noIbans);
    await expect(block(page).getByText(T.addressFromVies, { exact: true })).toBeVisible();
    await expect(blockBox(page, 'Улица')).toHaveValue('ул. Тестова');
    await expect(blockBox(page, '№')).toHaveValue('5 ет.2');
    await expect(blockBox(page, 'Град')).toHaveValue('СОФИЯ');
    await expect(blockBox(page, 'Пощ. код')).toHaveValue('1000');
    await blockBox(page, '№').fill('5');
  });

  await test.step('К12: редът, „Издай“ и „Издай“: фактурата е издадена, контрагентът е записан с адреса', async () => {
    const line = lineOf(page, 1);
    await productBox(line).fill('Разработка на софтуер');
    await productBox(line).press('Escape');
    await line.getByRole('textbox', { name: S.unitPrice, exact: true }).fill('100');
    await button(page, S.issue).click(); // К12: click 3
    await expect(issueQuestion(page)).toContainText(S.question('0000000001', 'Клиент Едно ООД', '120,00 €'));
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click(); // К12: click 4
    await expect(invoiceHeading(page, '0000000001')).toBeVisible({ timeout: 15_000 });
    const saved = (await listCounterparties(s.token, s.companyId)).body as { items: Record<string, unknown>[] };
    expect(saved.items).toEqual([
      expect.objectContaining({ name: 'Клиент Едно ООД', eik: '999000113', street: 'ул. Тестова', streetNumber: '5', city: 'СОФИЯ', postalCode: '1000' }),
    ]);
  });
});
