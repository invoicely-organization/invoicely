// S-32 Продукти и услуги: добавям, търся, спирам (doc "Регресионни сценарии (E2E): M2"; INV-224 К1–К7, К9, with the
// dialog of the approved sketches: „Име“ and „Цена без ДДС“, the kind, the code and the unit collapsed). Data: seed
// „Кантора Продажби“, празна. The real page against the real api of INV-156.
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { productsOf } from '../support/products';
import { kantoraProdazhbi, main, openFromMore } from '../support/counterparty-screens';
import {
  addButton, dialog, dialogBox, dialogButton, openDetails, openNewProduct, P, productRow, productRows, productSearch, productsUrl, rowAction, rowText,
  rowTexts, summary, unitField,
} from '../support/product-screens';

test.skip(!isLocal, 'local stack only');

const USLUGI_ROW = '1 · Консултантски услуги · услуга · час · 100,00 €';
const LAPTOP_ROW = '2 · Лаптоп · стока · бр. · 1 000,00 €';

test('S-32 Продукти и услуги: добавям, търся, спирам', async ({ page, kantora }) => {
  const { firmaA } = await kantoraProdazhbi(page, kantora);

  await test.step('1. Отварям Фирма А ЕООД, „Още“, „Продукти и услуги“: „Още няма продукти и услуги…“ и „Добави“', async () => {
    await page.goto(productsUrl(firmaA).replace('/products', '/tasks'));
    await openFromMore(page, P.title); // К1: the row of „Още“ is on
    await expect(main(page).getByText(P.empty, { exact: true })).toBeVisible(); // К1
    await expect(addButton(page)).toBeVisible(); // К1
    await expect(main(page).getByText('Фирма А ЕООД', { exact: true })).toBeVisible(); // К2: the muted line
  });

  await test.step('2. „Добави“: „Име“ и „Цена без ДДС“, свито „вид услуга · код 1 · мярка час“. „Консултантски услуги“, 100, „Запиши“ два пъти бързо: един ред', async () => {
    await openNewProduct(page);
    await expect(dialog(page).getByRole('textbox')).toHaveCount(2); // К4
    await expect(summary(page)).toContainText('вид услуга'); // К4
    await expect(summary(page)).toContainText('код 1'); // К4: the next free code
    await expect(summary(page)).toContainText('мярка час'); // К4
    await dialogBox(page, P.name).fill('Консултантски услуги');
    await dialogBox(page, P.price).fill('100');
    await dialogButton(page, P.save).dblclick();
    await expect(dialog(page)).toHaveCount(0); // К7
    await expect(page.getByText(P.added('Консултантски услуги'), { exact: true })).toBeVisible(); // К7
    await expect(productRows(page)).toHaveCount(1);
    expect(await rowTexts(page)).toEqual([USLUGI_ROW]); // К2, К7
    const rows = await productsOf(firmaA);
    expect(rows.map((r) => r.name)).toEqual(['Консултантски услуги']); // К7: "правят един продукт"
    expect(rows[0]).toMatchObject({ code: '1', kind: 'service', unitCode: 'HUR', cn8Code: '00000000', defaultUnitPrice: '100.0000', isActive: true });
    await page.reload();
    await expect(productRows(page)).toHaveCount(1); // К7: "остава след презареждане"
    expect(await rowTexts(page)).toEqual([USLUGI_ROW]);
  });

  await test.step('3. „Добави“, „Промени вид, код, мярка“, „Стока“, „Лаптоп“, код по КН „8471300“: „Кодът по КН е 8 цифри“. С „84713000“ и цена „1 000,00“ записът минава с код „2“', async () => {
    await openNewProduct(page);
    await dialogBox(page, P.name).fill('Лаптоп');
    await openDetails(page); // К5
    await expect(dialogBox(page, P.code)).toHaveValue('2');
    await expect(unitField(page)).toHaveText('час');
    await expect(dialogBox(page, P.cn8)).toHaveCount(0);
    await dialogButton(page, P.goods).click();
    await expect(unitField(page)).toHaveText('бр.'); // К5
    await dialogBox(page, P.cn8).fill('8471300');
    await dialogButton(page, P.save).click();
    await expect(dialogBox(page, P.cn8)).toHaveAccessibleDescription(new RegExp(P.cn8Wrong)); // К6: under the field
    await expect(dialogBox(page, P.name)).toHaveValue('Лаптоп'); // К6: "остава отворен с въведеното"
    expect(await productsOf(firmaA)).toHaveLength(1);
    await dialogBox(page, P.cn8).fill('84713000');
    await dialogBox(page, P.price).fill('1 000,00');
    await dialogButton(page, P.save).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(productRows(page)).toHaveCount(2);
    expect(await rowTexts(page)).toEqual([USLUGI_ROW, LAPTOP_ROW]); // К2
    expect((await productsOf(firmaA))[1]).toMatchObject({ code: '2', kind: 'goods', unitCode: 'H87', cn8Code: '84713000', defaultUnitPrice: '1000.0000' });
  });

  await test.step('4. „Добави“ с код „1“: „Вече има продукт с код 1“ под „Код“, детайлите са отворени; втори не се създава', async () => {
    await openNewProduct(page);
    await dialogBox(page, P.name).fill('Обучение');
    await openDetails(page);
    await dialogBox(page, P.code).fill('1');
    await dialogButton(page, P.hideDetails).click();
    await dialogButton(page, P.save).click();
    await expect(dialogBox(page, P.code)).toHaveAccessibleDescription(P.codeExists('1')); // К6: under „Код“, the details are open
    await expect(dialogBox(page, P.code)).toHaveValue('1');
    await expect(dialogBox(page, P.name)).toHaveValue('Обучение');
    expect(await productsOf(firmaA)).toHaveLength(2);
    await dialogButton(page, P.cancel).click(); // К12
    await expect(dialog(page)).toHaveCount(0);
    expect(await productsOf(firmaA)).toHaveLength(2);
  });

  await test.step('5. Търся „лап“: само „Лаптоп“, и след презареждане; „няма такъв“: „Няма продукти и услуги по търсенето“', async () => {
    await productSearch(page).fill('лап');
    await expect(productRows(page)).toHaveCount(1); // К3
    await expect(productRow(page, 'Лаптоп')).toBeVisible();
    await expect(page).toHaveURL(/[?&]q=/);
    await page.reload();
    await expect(productSearch(page)).toHaveValue('лап'); // К3: "търсенето оцелява при презареждане"
    await expect(productRows(page)).toHaveCount(1);
    await productSearch(page).fill('няма такъв');
    await expect(main(page).getByText(P.noMatch, { exact: true })).toBeVisible(); // К3
    await productSearch(page).fill('');
    await expect(productRows(page)).toHaveCount(2);
  });

  await test.step('6. „Спри“ на „Лаптоп“: чип „спрян“, връзката е „Пусни“, „Спрян: Лаптоп“, и след презареждане. „Пусни“ го връща', async () => {
    await rowAction(page, 'Лаптоп', P.stop).click();
    await expect(page.getByText(P.stoppedToast('Лаптоп'), { exact: true })).toBeVisible(); // К9
    await expect(productRow(page, 'Лаптоп').getByText(P.stopped, { exact: true })).toBeVisible(); // К9
    await expect(rowAction(page, 'Лаптоп', P.start)).toBeVisible(); // К9
    await expect(productRow(page, 'Консултантски услуги').getByText(P.stopped, { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(productRow(page, 'Лаптоп').getByText(P.stopped, { exact: true })).toBeVisible(); // К9: "и след презареждане"
    expect((await productsOf(firmaA)).map((r) => [r.name, r.isActive])).toEqual([['Консултантски услуги', true], ['Лаптоп', false]]); // nothing is deleted
    await rowAction(page, 'Лаптоп', P.start).click();
    await expect(page.getByText(P.startedToast('Лаптоп'), { exact: true })).toBeVisible(); // К9
    await expect(rowAction(page, 'Лаптоп', P.stop)).toBeVisible();
    await expect(productRow(page, 'Лаптоп').getByText(P.stopped, { exact: true })).toHaveCount(0);
    expect(await rowText(productRow(page, 'Лаптоп'))).toBe(LAPTOP_ROW);
  });
});
