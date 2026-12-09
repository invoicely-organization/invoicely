// INV-226 "Издавам фактура, без да напускам „Нова фактура“: контрагент, номер и мярка във формата": the screens in a
// real browser against the local stack. The number as the api takes it is in inv226-nomer-vav-fakturata-api.spec.ts.
// INV-227 changed the form: „+ Добави нов контрагент“ and „+ Нов: „…““ are the first rows of the lists, the form
// opens with one empty line, and the address of VIES comes in its real shape (К13); its own scenario is
// inv227-spisaci-pri-klik.spec.ts.
// Data of the scenarios of M2: Фирма А ЕООД with its bank account and nothing issued, the day of the stack is
// 30.11.2026; ЕИК 999000113 is Клиент Едно ООД in the fake VIES, 999000145 has no data there.
import type { Locator, Page } from '@playwright/test';
import { orangeButtons, seriousOrCritical } from '../support/a11y';
import { createBankAccount, IBAN } from '../support/bank-accounts';
import { createCompany, FIRMA_A } from '../support/companies';
import { chooseCountry, main } from '../support/counterparty-screens';
import { listCounterparties } from '../support/counterparties';
import { isLocal, web } from '../support/env';
import { MARIA, salesFirm, waitForPdf } from '../support/issued-invoices';
import type { Kantora, KantoraOptions } from '../support/kantora';
import { listProducts } from '../support/products';
import { accessToken } from '../support/registration';
import { button, heading, INVOICE_PATH, invoiceHeading, issueQuestion, lineOf, logInAs, newInvoiceUrl, numberBox, S, totals } from '../support/sales-screens';
import { expect, test } from '../support/test';

test.describe.configure({ mode: 'parallel' });

// The texts of the task, as written there.
const T = {
  noCounterparty: (typed: string) => `Няма контрагент „${typed}“`, // К1
  addCounterparty: 'Добави нов контрагент', // К1
  block: 'Нов контрагент', // К2
  cancel: 'Откажи', // К7, К17
  fromVies: 'от VIES', // К3
  eikVat: 'ЕИК 999000113 · ДДС BG999000113', // К3
  bgCompany: 'вид българска фирма', // К3
  noIbans: 'без банкови сметки', // К3
  change: 'Промени', // К3
  viesNoData: 'Няма данни във VIES, въведи ги на ръка', // К4
  type: 'Вид', // К5
  types: ['Българска фирма', 'Фирма от ЕС', 'Фирма извън ЕС', 'Физическо лице'], // К5
  nonEuNoVies: 'Фирма извън ЕС не се проверява във VIES.', // К5
  nonEuVat: 'Без ДДС: услуга за клиент извън ЕС', // К6
  nonEuNote: 'Клиент извън ЕС: редовете са „Без ДДС: услуга за клиент извън ЕС“. За стока избери „0%: износ на стоки извън ЕС“.', // К6
  nonEuTotal: 'Без ДДС, чл. 21, ал. 2 ЗДДС 0,00 €', // К6
  nonEuBasis: 'Основание: чл. 21, ал. 2 ЗДДС', // К6
  required: 'Задължително поле', // К8
  exists: 'Контрагентът вече съществува.', // К8
  chooseIt: 'Избери го', // К8
  unit: 'Мярка', // К9
  vat: 'ДДС', // К9
  newProduct: (typed: string) => `Нов: „${typed}“ · влиза в „Продукти и услуги“ при издаване`, // К11; INV-227 К8
  firstHint: 'Първата фактура започва номерацията', // К12
  firstPlaceholder: 'напр. 0000000001', // К12
  willBe32: 'Ще е 0000000032. Следващите са 0000000033, 0000000034…', // К13
  notAfter40: 'Номерът трябва да е след последния издаден 0000000040', // К15
  skipped: 'Липсват номера 0000000033 до 0000000039.', // К16
  inOrder: 'Номерата трябва да са поредни. Продължи само ако тези фактури са издадени в друга програма.', // К16
  back33: 'Върни 0000000033', // К16
  willSkip: 'Номерата 0000000033 до 0000000039 ще липсват.', // К16
  lastIssued: 'Последен издаден: 0000000040 от 30.11.2026', // К18
  next41: 'Следващ номер: 0000000041', // К18
  explanation: 'Номерата идват от издадените фактури. Първата фактура задава началото, а номерът може да се смени направо в нея.', // К18
} as const;

type KantoraFixture = (options?: KantoraOptions) => Promise<Kantora>;

interface FirstFirm extends Kantora {
  token: string;
  companyId: string;
}

// К20: a new user: Фирма А ЕООД with its bank account, and no counterparty, product or number yet.
async function firstFirm(kantora: KantoraFixture): Promise<FirstFirm> {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  await createBankAccount(token, companyId, { iban: IBAN.dsk, bankName: 'Банка ДСК', currency: 'EUR' });
  return { ...k, token, companyId };
}

const counterpartyBox = (page: Page): Locator => main(page).getByRole('combobox', { name: S.counterparty, exact: true });
const block = (page: Page): Locator => main(page).getByRole('region', { name: T.block, exact: true });
const blockBox = (page: Page, name: string): Locator => block(page).getByRole('textbox', { name, exact: true });
const lineText = (line: Locator): Locator => line.getByRole('combobox', { name: S.product, exact: true });
const windows = (page: Page): Locator => page.getByRole('dialog').or(page.getByRole('alertdialog'));

// К19: no window is open, and the one orange button of the form is „Издай“.
async function noWindowOneAction(page: Page): Promise<void> {
  await expect(windows(page)).toHaveCount(0);
  expect(await orangeButtons(main(page))).toEqual([S.issue]);
}

// Line n, after „Добави ред“ when n > 1 (INV-227 К7), then its text typed and nothing chosen (К10), its unit and price.
async function typeLine(page: Page, n: number, text: string, unit: string | null, unitPrice: string): Promise<void> {
  if (n > 1) await button(page, S.addLine).click();
  const line = lineOf(page, n);
  await lineText(line).fill(text);
  if (unit !== null) {
    await line.getByRole('combobox', { name: T.unit, exact: true }).click();
    await page.getByRole('option', { name: unit, exact: true }).click();
  }
  await line.getByRole('textbox', { name: S.unitPrice, exact: true }).fill(unitPrice);
}

async function chooseKlientEdno(page: Page): Promise<void> {
  await counterpartyBox(page).fill('Клиент Ед');
  await page.getByRole('option', { name: /^Клиент Едно ООД/ }).click();
}

// „Продажби“ from the menu of the firm, then „Нова фактура“: the path of the user, through the cache of the app.
async function newInvoiceFromSales(page: Page): Promise<void> {
  await page.getByRole('navigation', { name: 'Меню на фирмата' }).getByRole('link', { name: S.nav, exact: true }).click();
  await expect(heading(page, S.title)).toBeVisible();
  await main(page).getByRole('link', { name: S.newInvoice, exact: true }).click();
  await expect(heading(page, S.newInvoice)).toBeVisible();
}

test('К20, К1–К3, К7, К9, К10, К12–К19: първата фактура на нова фирма: контрагент от VIES в блока, ред с мярка, № 32, после 33, скок на 40 и „Номерация“', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(180_000);
  const s = await firstFirm(kantora);
  await logInAs(page, s);
  await page.goto(newInvoiceUrl(s.companyId));
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К12: празно „Фактура №“ с „напр. 0000000001“ и „Първата фактура започва номерацията“', async () => {
    await expect(numberBox(page)).toHaveValue('');
    await expect(numberBox(page)).toHaveAttribute('placeholder', T.firstPlaceholder);
    await expect(main(page).getByText(T.firstHint, { exact: true })).toBeVisible();
  });

  await test.step('К1, К2: „Няма контрагент „999000113““ и „+ Добави нов контрагент“ отварят блок в самата форма', async () => {
    await counterpartyBox(page).fill('999000113');
    await expect(page.getByRole('status').filter({ hasText: T.noCounterparty('999000113') })).toBeVisible();
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    await expect(block(page)).toBeVisible();
    await expect(windows(page)).toHaveCount(0);
    await expect(page).toHaveURL(newInvoiceUrl(s.companyId)); // К2: no other page
    await expect(numberBox(page)).toBeVisible(); // К2: the rest of the invoice stays
  });

  await test.step('К3: „Клиент Едно ООД“ „от VIES“, ЕИК и ДДС номер, адресът в полетата, видът свит', async () => {
    await expect(block(page)).toContainText('Клиент Едно ООД', { timeout: 10_000 });
    await expect(block(page)).toContainText(T.fromVies);
    await expect(block(page)).toContainText(T.eikVat);
    await expect(blockBox(page, 'Улица')).toHaveValue('ул. Тестова');
    await expect(blockBox(page, '№')).toHaveValue('5 ет.2'); // INV-227 К13: the real shape of VIES
    await expect(blockBox(page, 'Град')).toHaveValue('СОФИЯ');
    await expect(blockBox(page, 'Пощ. код')).toHaveValue('1000');
    await expect(block(page)).toContainText(T.bgCompany);
    await expect(block(page)).toContainText(T.noIbans);
    await expect(block(page).getByRole('button', { name: T.change, exact: true })).toBeVisible();
  });

  await test.step('К9, К10: редът (вече там, INV-227 К7) е 1 „бр.“; „Разработка на софтуер“ се пише, без да се избира, с „час“ и 1000', async () => {
    const line = lineOf(page, 1);
    await expect(line.getByRole('textbox', { name: S.quantity, exact: true })).toHaveValue('1');
    await expect(line.getByRole('combobox', { name: T.unit, exact: true })).toHaveText('бр.');
    for (const head of [S.product, S.quantity, T.unit, S.unitPrice, T.vat, 'Стойност']) await expect(main(page).getByText(head, { exact: true }).first()).toBeAttached();
    await expect(line.getByText(/код/i)).toHaveCount(0); // К9: no code of a product
    await lineText(line).fill('Разработка на софтуер');
    await line.getByRole('combobox', { name: T.unit, exact: true }).click();
    await page.getByRole('option', { name: 'час', exact: true }).click();
    await line.getByRole('textbox', { name: S.unitPrice, exact: true }).fill('1000');
    await expect(totals(page)).toContainText('1 200,00 €', { timeout: 5000 });
    await expect(windows(page)).toHaveCount(0); // К10: no window for a product
  });

  await test.step('К13: 32 е „Ще е 0000000032. Следващите са 0000000033, 0000000034…“, без предупреждение', async () => {
    await numberBox(page).fill('32');
    await expect(main(page).getByText(T.willBe32, { exact: true })).toBeVisible();
    await expect(main(page).getByText(/^Липсват номера/)).toHaveCount(0);
    await noWindowOneAction(page);
    // К19: no red line about the start number and no link to „Номерация“ in the form.
    await expect(main(page).getByRole('link', { name: S.numbering, exact: true })).toHaveCount(0);
    await expect(main(page).getByRole('alert')).toHaveCount(0);
  });

  await test.step('К17: „Издай“ слага въпроса на мястото на бутоните; „Откажи“ ги връща', async () => {
    await button(page, S.issue).click();
    const question = issueQuestion(page);
    await expect(question).toContainText(S.question('0000000032', 'Клиент Едно ООД', '1 200,00 €'));
    await expect(question).toContainText(S.noChange);
    await expect(windows(page)).toHaveCount(0);
    await expect(numberBox(page)).toBeVisible(); // the form stays in view
    await question.getByRole('button', { name: T.cancel, exact: true }).click();
    await expect(issueQuestion(page)).toHaveCount(0);
    await expect(button(page, S.saveDraft)).toBeVisible();
  });

  await test.step('К17, К20: „Издай“ и „Издай“: фактура 0000000032 със съобщение', async () => {
    await button(page, S.issue).click();
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click();
    await expect(invoiceHeading(page, '0000000032')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(S.issuedToast('0000000032'), { exact: true })).toBeVisible();
    // К20: the issued invoice has its PDF.
    const invoiceId = INVOICE_PATH.exec(new URL(page.url()).pathname)?.[1] ?? '';
    expect((await waitForPdf(s.token, s.companyId, invoiceId)).body).toMatchObject({ status: 'ready' });
    await expect(page.getByRole('main').getByRole('link', { name: S.downloadPdf, exact: true })).toBeVisible({ timeout: 15_000 });
  });

  await test.step('К7, К10: контрагентът е в „Контрагенти“, редът е продукт с „час“ и 1000', async () => {
    const counterparties = (await listCounterparties(s.token, s.companyId)).body as { items: { name: string; eik: string | null; street: string | null }[] };
    expect(counterparties.items).toEqual([expect.objectContaining({ name: 'Клиент Едно ООД', eik: '999000113', street: 'ул. Тестова' })]);
    const products = (await listProducts(s.token, s.companyId)).body as { items: { name: string; unitCode: string; defaultUnitPrice: string | null }[] };
    expect(products.items).toHaveLength(1);
    expect(products.items[0]).toMatchObject({ name: 'Разработка на софтуер', unitCode: 'HUR' });
    expect(Number(products.items[0]?.defaultUnitPrice)).toBe(1000);
  });

  await test.step('К14, К7: следващата „Нова фактура“ е с 0000000033 и намира контрагента и продукта', async () => {
    await newInvoiceFromSales(page);
    await expect(numberBox(page)).toHaveValue('0000000033');
    await chooseKlientEdno(page);
    await lineText(lineOf(page, 1)).fill('Разработ');
    await expect(page.getByRole('option', { name: /^Разработка на софтуер · час · 1\s000,00\s€$/ })).toBeVisible();
    await page.getByRole('option', { name: /^Разработка на софтуер/ }).click();
    await expect(lineOf(page, 1).getByRole('textbox', { name: S.unitPrice, exact: true })).toHaveValue(/^1\s000,00$/);
  });

  await test.step('К16: 40 дава жълто предупреждение; „Върни 0000000033“ слага 33 и го маха', async () => {
    await numberBox(page).fill('40');
    await expect(main(page).getByText(T.skipped, { exact: true })).toBeVisible();
    await expect(main(page).getByText(T.inOrder, { exact: true })).toBeVisible();
    await expect(numberBox(page)).toHaveClass(/border-warning/);
    await button(page, T.back33).click();
    await expect(numberBox(page)).toHaveValue('0000000033');
    await expect(main(page).getByText(T.skipped, { exact: true })).toHaveCount(0);
  });

  await test.step('К16: с 40 въпросът казва кои номера ще липсват, а фактурата е 0000000040', async () => {
    await numberBox(page).fill('40');
    await button(page, S.issue).click();
    const question = issueQuestion(page);
    await expect(question).toContainText(S.question('0000000040', 'Клиент Едно ООД', '1 200,00 €'));
    await expect(question).toContainText(T.willSkip);
    await question.getByRole('button', { name: S.issue, exact: true }).click();
    await expect(invoiceHeading(page, '0000000040')).toBeVisible({ timeout: 15_000 });
  });

  await test.step('К16, К15: следващата предлага 0000000041; 30 спира „Издай“ под полето', async () => {
    await newInvoiceFromSales(page);
    await expect(numberBox(page)).toHaveValue('0000000041');
    await chooseKlientEdno(page);
    await typeLine(page, 1, 'Разработка на софтуер', null, '100');
    await numberBox(page).fill('30');
    await button(page, S.issue).click();
    await expect(main(page).getByText(T.notAfter40, { exact: true })).toBeVisible();
    await expect(issueQuestion(page)).toHaveCount(0);
    await expect(numberBox(page)).toHaveValue('30');
  });

  await test.step('К18: „Номерация“ казва последния 0000000040 от 30.11.2026 и следващия 0000000041', async () => {
    await page.goto(web(`/c/${s.companyId}/numbering`));
    await expect(main(page).getByText(T.explanation, { exact: true })).toBeVisible();
    await expect(main(page).getByText(T.lastIssued, { exact: true })).toBeVisible();
    await expect(main(page).getByText(T.next41, { exact: true })).toBeVisible();
  });
});

test('К4, К5, К6, К7, К8: блокът на ръка: ЕИК без VIES, задължителните полета, „Откажи“, „Acme Inc.“ извън ЕС без ДДС', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(180_000);
  const s = await firstFirm(kantora);
  await logInAs(page, s);
  await page.goto(newInvoiceUrl(s.companyId));
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К4: 999000145: „Няма данни във VIES“, курсорът в празното „Име“, ЕИК остава, адресът празен', async () => {
    await counterpartyBox(page).fill('999000145');
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    await expect(block(page)).toContainText(T.viesNoData, { timeout: 10_000 });
    await expect(blockBox(page, 'Име')).toBeFocused();
    await expect(blockBox(page, 'Име')).toHaveValue('');
    await expect(blockBox(page, 'ЕИК')).toHaveValue('999000145');
    await expect(blockBox(page, 'ДДС номер')).toHaveValue('');
    for (const field of ['Улица', '№', 'Град', 'Пощ. код']) await expect(blockBox(page, field)).toHaveValue('');
  });

  await test.step('К8: „Издай“ с празни име, улица и град: „Задължително поле“ под тях, нищо не се издава', async () => {
    await typeLine(page, 1, 'Консултация', null, '100');
    await button(page, S.issue).click();
    await expect(block(page).getByText(T.required, { exact: true })).toHaveCount(3);
    await expect(issueQuestion(page)).toHaveCount(0);
    await expect(blockBox(page, 'ЕИК')).toHaveValue('999000145');
    await expect(lineText(lineOf(page, 1))).toHaveValue('Консултация');
  });

  await test.step('К7: „Откажи“ затваря блока, „Контрагент“ е празно и нищо не е записано', async () => {
    await block(page).getByRole('button', { name: T.cancel, exact: true }).click();
    await expect(block(page)).toHaveCount(0);
    await expect(counterpartyBox(page)).toHaveValue('');
    expect(((await listCounterparties(s.token, s.companyId)).body as { items: unknown[] }).items).toEqual([]);
  });

  await test.step('К5: „Acme Inc.“ дава четирите вида с „Българска фирма“ и името; извън ЕС са Име, Държава, Регистров номер', async () => {
    await counterpartyBox(page).fill('Acme Inc.');
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    const kinds = block(page).getByRole('group', { name: T.type, exact: true }).getByRole('button');
    await expect(kinds).toHaveText([...T.types]);
    await expect(kinds.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(blockBox(page, 'Име')).toHaveValue('Acme Inc.');
    await kinds.filter({ hasText: 'Фирма извън ЕС' }).click();
    await expect(block(page).getByRole('combobox', { name: 'Държава', exact: true })).toBeVisible();
    await expect(blockBox(page, 'Регистров номер')).toBeVisible();
    await expect(blockBox(page, 'ЕИК')).toHaveCount(0);
    await expect(blockBox(page, 'ДДС номер')).toHaveCount(0);
    await expect(block(page)).toContainText(T.nonEuNoVies);
  });

  await test.step('К6: редът е „Без ДДС: услуга за клиент извън ЕС“, бележката под редовете и сумите без ДДС', async () => {
    await expect(lineOf(page, 1).getByRole('combobox', { name: T.vat, exact: true })).toHaveText(T.nonEuVat);
    await expect(main(page).getByText(T.nonEuNote, { exact: true })).toBeVisible();
    await expect(totals(page)).toContainText(T.nonEuTotal, { timeout: 5000 });
  });

  await test.step('К8: държавата и адресът са задължителни; попълнени, фактурата се издава с „Основание: чл. 21, ал. 2 ЗДДС“', async () => {
    await button(page, S.issue).click();
    await expect(block(page).getByText(T.required, { exact: true })).toHaveCount(3); // country, street, city
    await chooseCountry(page, 'Съедин', 'Съединени щати');
    await blockBox(page, 'Улица').fill('Main Street');
    await blockBox(page, '№').fill('1');
    await blockBox(page, 'Град').fill('New York');
    await button(page, S.issue).click();
    await expect(issueQuestion(page)).toContainText(S.question('0000000001', 'Acme Inc.', '100,00 €'));
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click();
    await expect(invoiceHeading(page, '0000000001')).toBeVisible({ timeout: 15_000 });
    await expect(main(page).getByText(T.nonEuBasis, { exact: true })).toBeVisible();
  });
});

test('К8, К11, К21: съществуващ контрагент от блока с „Избери го“, предложение на продукт и формата с клавиатура', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  test.setTimeout(180_000);
  const s = await salesFirm(kantora);
  await logInAs(page, s);
  await page.goto(newInvoiceUrl(s.companyId));
  await expect(heading(page, S.newInvoice)).toBeVisible();

  await test.step('К11, К21: „Консулт“ предлага „Консултантски услуги · час · 100,00 €“ под „Нов: „Консулт““; стрелки и Enter пълнят реда', async () => {
    const line = lineOf(page, 1);
    await lineText(line).fill('Консулт');
    await expect(page.getByRole('option', { name: /^Консултантски услуги · час · 100,00\s€$/ })).toBeVisible();
    await expect(page.getByRole('option').first()).toHaveText(T.newProduct('Консулт')); // INV-227 К8
    await lineText(line).press('ArrowDown');
    await lineText(line).press('ArrowDown');
    await lineText(line).press('Enter');
    await expect(lineText(line)).toHaveValue('Консултантски услуги');
    await expect(line.getByRole('combobox', { name: T.unit, exact: true })).toHaveText('час');
    await expect(line.getByRole('textbox', { name: S.unitPrice, exact: true })).toHaveValue('100,00');
  });

  await test.step('К21: Esc затваря списъка, после блока „Нов контрагент“', async () => {
    await counterpartyBox(page).fill('Нов клиент');
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    await expect(block(page)).toBeVisible();
    await blockBox(page, 'Име').press('Escape');
    await expect(block(page)).toHaveCount(0);
    await button(page, S.addLine).click();
    await lineText(lineOf(page, 2)).fill('Лапт');
    await expect(page.getByRole('option').first()).toBeVisible();
    await lineText(lineOf(page, 2)).press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    await lineOf(page, 2).getByRole('button', { name: 'Махни ред 2', exact: true }).click();
  });

  await test.step('К8: ЕИК на съществуващ контрагент: „Контрагентът вече съществува.“ и „Избери го“ го слага във фактурата', async () => {
    await counterpartyBox(page).fill('Нов клиент');
    await page.getByRole('option', { name: T.addCounterparty, exact: true }).click();
    await blockBox(page, 'ЕИК').fill('999000113');
    // INV-227 К5: what VIES found is shown as the company „от VIES“, the type collapsed.
    await expect(block(page)).toContainText(T.eikVat, { timeout: 10_000 });
    await expect(block(page)).toContainText('Клиент Едно ООД');
    await button(page, S.issue).click();
    await issueQuestion(page).getByRole('button', { name: S.issue, exact: true }).click();
    await expect(block(page)).toContainText(T.exists);
    await block(page).getByRole('button', { name: T.chooseIt, exact: true }).click();
    await expect(block(page)).toHaveCount(0);
    await expect(counterpartyBox(page)).toHaveValue(/Клиент Едно ООД/);
  });

  await test.step('К21: всяко поле е с етикет, без нарушения на axe', async () => {
    expect(await seriousOrCritical(page)).toEqual([]);
  });
});
