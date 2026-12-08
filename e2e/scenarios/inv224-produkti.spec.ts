// INV-224 "Добавям продукт или услуга: от „Добави“ до реда в списъка": what only a real browser against the real api
// shows, besides the scenario S-32: К1 and К4 on staging (@smoke, read only), К5 (a unit chosen by hand), К8 (a change,
// and a change by a colleague meanwhile), К11 (another workspace), К12 (one orange button, the keyboard, the visible
// focus, axe). К10 is a part without a screen yet; its test is in apps/web.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { addColleague, createCompany, FIRMA_A, FIRMA_B, FIRMA_V, workspaceIdOf } from '../support/companies';
import { createProduct, LAPTOP, patchProduct, productsOf, USLUGI } from '../support/products';
import { focusIsVisible, focusedLabel, orangeButtons, seriousOrCritical } from '../support/a11y';
import { kantoraProdazhbi, main, openFromMore } from '../support/counterparty-screens';
import {
  addButton, chooseUnit, dialog, dialogBox, dialogButton, openDetails, openNewProduct, P, productRow, productRows, productsUrl, rowAction, rowText,
  summary, unitField,
} from '../support/product-screens';

// „Лаптоп“ of the task, with its price (1 000,00 €).
const LAPTOP_PRICED = { ...LAPTOP, defaultUnitPrice: '1000' } as const;

test('К1, К4 на staging, „Продукти и услуги“: от „Още“ се отваря списъкът или „Още няма продукти и услуги“; „Добави“ отваря диалога с „Име“ и „Цена без ДДС“', { tag: '@smoke' }, async ({ page, account }) => {
  test.setTimeout(120_000);
  if (isLocal) {
    const token = await accessToken(account.email, account.password);
    const ws = await workspaceIdOf(token);
    await createCompany(token, ws, FIRMA_A); // the doc's seed "Тестова кантора"
    await createCompany(token, ws, FIRMA_B);
  }
  await page.goto(web('/'));
  await logIn(page, account);
  await page.getByRole('main').getByRole('link', { name: FIRMA_A.name }).first().click();
  await openFromMore(page, P.title); // К1: the row „Продукти и услуги“ of „Още“ is on
  await expect(main(page).getByText(FIRMA_A.name, { exact: true })).toBeVisible(); // К2: the muted line
  await expect(addButton(page)).toBeVisible(); // К1
  await expect(main(page).getByText(P.empty, { exact: true }).or(productRows(page).first())).toBeVisible(); // К1 or К2
  await openNewProduct(page); // К4: reads only, nothing is saved
  await expect(dialogBox(page, P.price)).toBeVisible();
  await expect(dialogButton(page, P.changeDetails)).toBeVisible();
  await dialogButton(page, P.cancel).click(); // К12
  await expect(dialog(page)).toHaveCount(0);
});

test('К5: the unit follows the kind („час“ for a service, „бр.“ for goods) until it is chosen by hand', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const { firmaA } = await kantoraProdazhbi(page, kantora);
  await page.goto(productsUrl(firmaA));
  await openNewProduct(page);
  await dialogBox(page, P.name).fill('Кафе');
  await openDetails(page);
  await dialogButton(page, P.goods).click();
  await expect(unitField(page)).toHaveText('бр.'); // К5
  await dialogButton(page, P.service).click();
  await expect(unitField(page)).toHaveText('час');
  await chooseUnit(page, 'кг');
  await dialogButton(page, P.goods).click();
  await expect(unitField(page)).toHaveText('кг'); // chosen by hand: the kind no longer moves it
  await dialogButton(page, P.hideDetails).click(); // К5: nothing typed is lost
  await expect(summary(page)).toContainText('вид стока');
  await expect(summary(page)).toContainText('мярка кг');
  await dialogButton(page, P.save).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await rowText(productRow(page, 'Кафе'))).toBe('1 · Кафе · стока · кг · ');
  expect((await productsOf(firmaA))[0]).toMatchObject({ kind: 'goods', unitCode: 'KGM', cn8Code: null, defaultUnitPrice: null });
});

test('К8: „Промени“ на „Лаптоп“, цена 950: редът показва 950,00 € и „Записано: Лаптоп“; a colleague changes it meanwhile: „… Твоите промени не са записани.“ and my price stays', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  // The colleague is in the workspace before the company is made, so he has access to it.
  const maria = await kantora({ name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' });
  const georgi = await addColleague(maria, 'Георги Тестов', 'georgi');
  const token = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(token, maria.workspaceId, FIRMA_A);
  await createProduct(token, firmaA, USLUGI);
  const laptop = await createProduct(token, firmaA, LAPTOP_PRICED);
  await page.goto(web('/'));
  await logIn(page, maria);
  await expect(page.getByText(FIRMA_A.name).first()).toBeVisible();
  await page.goto(productsUrl(firmaA));
  await expect(productRows(page)).toHaveCount(2);

  await test.step('The price 950 is saved', async () => {
    await rowAction(page, 'Лаптоп', P.change).click();
    await expect(dialogBox(page, P.name)).toHaveValue('Лаптоп');
    await dialogBox(page, P.price).fill('950');
    await dialogButton(page, P.save).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(P.saved('Лаптоп'), { exact: true })).toBeVisible(); // К8
    expect(await rowText(productRow(page, 'Лаптоп'))).toBe('2 · Лаптоп · стока · бр. · 950,00 €'); // К8
  });

  await test.step('A colleague saves first: my changes are not saved and stay in the dialog; the next „Запиши“ writes them over his version', async () => {
    await rowAction(page, 'Лаптоп', P.change).click();
    await expect(dialogBox(page, P.name)).toHaveValue('Лаптоп');
    await dialogBox(page, P.price).fill('900');
    const theirs = await patchProduct(await accessToken(georgi.email, georgi.password), firmaA, laptop.id, { name: 'Лаптоп 15', version: laptop.version + 1 });
    expect(theirs.status).toBe(200);
    await dialogButton(page, P.save).click();
    await expect(dialog(page).getByText(/^Продуктът е променен .*Твоите промени не са записани\.$/)).toBeVisible(); // К8
    await expect(dialogBox(page, P.price)).toHaveValue('900'); // what I typed stays
    await expect(dialogBox(page, P.name)).toHaveValue('Лаптоп 15'); // the field I did not touch shows his change
    expect((await productsOf(firmaA))[1]).toMatchObject({ name: 'Лаптоп 15', defaultUnitPrice: '950.0000' });
    await dialogButton(page, P.save).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await rowText(productRow(page, 'Лаптоп 15'))).toBe('2 · Лаптоп 15 · стока · бр. · 900,00 €');
  });
});

test('К11: Иван от Кантора Б отваря по адрес „Продукти и услуги“ на Фирма А: „Нямаш достъп до тази фирма“ с връзка към таблото', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const maria = await kantora({ name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' });
  const mariaToken = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  await createProduct(mariaToken, firmaA, USLUGI);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText(FIRMA_V.name).first()).toBeVisible();

  await page.goto(productsUrl(firmaA));
  await expect(main(page).getByText(P.noAccess, { exact: true })).toBeVisible(); // К11
  await expect(main(page).getByRole('link', { name: 'Към таблото', exact: true })).toBeVisible(); // К11
  await expect(page.getByText('Консултантски услуги')).toHaveCount(0);
  await expect(page.getByText(FIRMA_A.name)).toHaveCount(0);
  await expect(addButton(page)).toHaveCount(0);
});

test('К12: the list and the dialog with the keyboard only: one orange button, „Откажи“ white, Esc closes, the focus is seen, every field has a label, axe has no serious or critical violation', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const { token, firmaA } = await kantoraProdazhbi(page, kantora);
  await createProduct(token, firmaA, USLUGI);
  await createProduct(token, firmaA, LAPTOP_PRICED);

  await test.step('The list: the only orange button is „Добави“; „Промени“ and „Спри“ are links reached with Tab', async () => {
    await page.goto(productsUrl(firmaA));
    await expect(productRows(page)).toHaveCount(2);
    expect(await seriousOrCritical(page)).toEqual([]); // К12
    expect(await orangeButtons(main(page))).toEqual([P.add]); // К12
    await addButton(page).focus();
    expect((await focusIsVisible(page)).ok).toBe(true);
    await page.keyboard.press('Tab');
    expect(await focusedLabel(page)).toBe(P.search);
    expect((await focusIsVisible(page)).ok).toBe(true);
    for (const name of [P.change, P.stop]) {
      await page.keyboard.press('Tab');
      expect(await focusedLabel(page)).toBe(name);
      expect((await focusIsVisible(page)).ok).toBe(true); // К12
      const link = rowAction(page, 'Консултантски услуги', name);
      await expect(link).toBeFocused();
      expect(await link.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain('underline'); // a link, not a pill
    }
  });

  await test.step('The dialog: opened, filled and saved with the keyboard only; the orange button is „Запиши“', async () => {
    await addButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: P.dialog })).toBeVisible();
    await expect(dialogBox(page, P.name)).toBeFocused(); // the question of the dialog comes first
    expect(await seriousOrCritical(page)).toEqual([]); // К12: the dialog collapsed
    expect(await orangeButtons(dialog(page))).toEqual([P.save]); // К12
    await expect(page).toHaveURL(productsUrl(firmaA)); // К12: a dialog on the page, not a page

    await page.keyboard.press('Escape'); // К12
    await expect(dialog(page)).toHaveCount(0);
    await expect(addButton(page)).toBeFocused(); // the focus goes back where it was (ADR-001 §16)

    await page.keyboard.press('Enter');
    await expect(dialogBox(page, P.name)).toBeFocused();
    await dialogButton(page, P.changeDetails).focus();
    await page.keyboard.press('Enter');
    await expect(dialog(page).getByRole('group', { name: P.kind, exact: true })).toBeVisible();
    await dialogButton(page, P.goods).focus();
    await page.keyboard.press('Enter');
    await expect(dialogBox(page, P.cn8)).toBeVisible();
    expect(await seriousOrCritical(page)).toEqual([]); // К12: the details open

    const seen: string[] = [];
    await dialogBox(page, P.name).focus();
    for (let i = 0; i < 20; i += 1) {
      const label = await focusedLabel(page);
      const look = await focusIsVisible(page);
      expect(look.ok, `the focus is not seen on ${look.what}`).toBe(true); // К12
      expect(label, `no label on ${look.what}`).not.toBe(''); // К12
      seen.push(label);
      if (label === P.save) break;
      if (label === P.name) await page.keyboard.type('Монитор');
      if (label === P.price) await page.keyboard.type('300');
      if (label === P.cn8) await page.keyboard.type('85285210');
      await page.keyboard.press('Tab');
    }
    for (const label of [P.name, P.price, P.service, P.goods, P.code, P.unit, P.cn8, P.hideDetails, P.cancel, P.save]) {
      expect(seen, `the focus did not reach „${label}“`).toContain(label);
    }
    expect(seen.indexOf(P.cancel)).toBeLessThan(seen.indexOf(P.save));
    await page.keyboard.press('Enter'); // „Запиши“
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(P.added('Монитор'), { exact: true })).toBeVisible();
    expect(await rowText(productRow(page, 'Монитор'))).toBe('3 · Монитор · стока · бр. · 300,00 €');
  });
});
