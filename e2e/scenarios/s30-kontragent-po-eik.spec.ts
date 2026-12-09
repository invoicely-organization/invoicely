// S-30 Контрагент по ЕИК с данните от VIES; дубликат (doc "Регресионни сценарии (E2E): M2"; INV-223 К1, К3–К5, К8,
// К9, К2). Data: seed „Кантора Продажби“, празна. The real screen against the real api and the fake VIES
// (e2e/fixtures/vies.json: BG999000113 is „Клиент Едно ООД“, 999000145 has no data).
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { counterpartiesOf } from '../support/counterparties';
import {
  addLink, box, CARD_PATH, fillAddress, K, kantoraProdazhbi, listRows, listUrl, main, openFromMore, openNew, rowOf, saveButton, searchBox, title,
} from '../support/counterparty-screens';

test.skip(!isLocal, 'local stack only');

test('S-30 Контрагент по ЕИК с данните от VIES; дубликат', async ({ page, kantora }) => {
  const { firmaA } = await kantoraProdazhbi(page, kantora);

  await test.step('1. Отварям Фирма А ЕООД и „Контрагенти“: „Още няма контрагенти“ и „Добави контрагент“', async () => {
    await page.goto(listUrl(firmaA).replace('/counterparties', '/tasks'));
    await openFromMore(page);
    await expect(main(page).getByText(K.empty, { exact: true })).toBeVisible(); // К1
    await expect(addLink(page)).toBeVisible(); // К1
  });

  await test.step('2. „Добави контрагент“, ЕИК 999000114: „Невалиден ЕИК“; „Запиши“ не е активен', async () => {
    await openNew(page);
    await expect(main(page).getByText(K.eikHint, { exact: true })).toBeVisible(); // К3
    await expect(saveButton(page)).toBeDisabled(); // К3
    await box(page, K.eik).fill('999000114');
    await expect(main(page).getByText(K.invalidEik, { exact: true })).toBeVisible(); // К5
    await expect(saveButton(page)).toBeDisabled();
  });

  await test.step('3. ЕИК 999000113: „Клиент Едно ООД“ „от VIES“, ДДС BG999000113, адресът от VIES е в полетата', async () => {
    await box(page, K.eik).fill('999000113');
    await expect(main(page).getByText('Клиент Едно ООД', { exact: true })).toBeVisible(); // К4
    await expect(main(page).getByText(K.fromVies, { exact: true })).toBeVisible(); // К4
    await expect(main(page).getByText('ДДС BG999000113', { exact: true })).toBeVisible(); // К4
    await expect(main(page).getByText(K.addressFromVies, { exact: true })).toBeVisible(); // INV-227 К13
    // „ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000“, as the real VIES gives it (INV-227 К13).
    await expect(box(page, K.street)).toHaveValue('ул. Тестова');
    await expect(box(page, K.streetNumber)).toHaveValue('5 ет.2');
    await expect(box(page, K.city)).toHaveValue('СОФИЯ');
    await expect(box(page, K.postalCode)).toHaveValue('1000');
    await expect(main(page).getByRole('button', { name: K.change, exact: true })).toBeVisible(); // К4
  });

  await test.step('4. Променям адреса и натискам „Запиши“ два пъти бързо: картата на Клиент Едно ООД; един ред', async () => {
    await fillAddress(page, { street: 'ул. Тестова', streetNumber: '5', city: 'София', postalCode: '1000' });
    await saveButton(page).dblclick();
    await expect(title(page, 'Клиент Едно ООД')).toBeVisible(); // К8
    await expect(page).toHaveURL(CARD_PATH);
    await expect(page.getByText(K.added('Клиент Едно ООД'), { exact: true })).toBeVisible(); // К8
    const rows = await counterpartiesOf(firmaA);
    expect(rows.map((r) => r.name)).toEqual(['Клиент Едно ООД']); // К8: "правят един контрагент"
    expect(rows[0]).toMatchObject({ eik: '999000113', vatNumber: 'BG999000113', city: 'София' });
    await main(page).getByRole('link', { name: K.title, exact: true }).click(); // the link back
    await expect(listRows(page)).toHaveCount(1);
  });

  await test.step('5. „Добави контрагент“ пак с ЕИК 999000113 и „Запиши“: „Контрагентът вече съществува“ с връзка; втори няма', async () => {
    await openNew(page);
    await box(page, K.eik).fill('999000113');
    await expect(box(page, K.street)).toBeVisible();
    await saveButton(page).click();
    const alert = main(page).getByRole('alert').filter({ hasText: K.exists });
    await expect(alert).toBeVisible(); // К9
    await expect(alert.getByRole('link')).toHaveAttribute('href', CARD_PATH); // К9
    await expect(box(page, K.eik)).toHaveValue('999000113'); // К9: "въведеното остава"
    expect(await counterpartiesOf(firmaA)).toHaveLength(1);
  });

  await test.step('6. ЕИК 999000145: „Няма данни във VIES, въведи ги на ръка“; „Клиент Три ЕООД“ се записва без адрес', async () => {
    await box(page, K.eik).fill('999000145');
    await expect(main(page).getByText(K.viesNoData, { exact: true })).toBeVisible(); // К5
    await box(page, K.name).fill('Клиент Три ЕООД'); // the details opened by themselves
    await saveButton(page).click();
    await expect(title(page, 'Клиент Три ЕООД')).toBeVisible();
  });

  await test.step('7. В списъка търся „клиент т“, после 999000113: първо само Клиент Три ЕООД, после само Клиент Едно ООД', async () => {
    await page.goto(listUrl(firmaA));
    await expect(listRows(page)).toHaveCount(2);
    await searchBox(page).fill('клиент т');
    await expect(listRows(page)).toHaveCount(1); // К2
    await expect(rowOf(page, 'Клиент Три ЕООД')).toBeVisible();
    await expect(page).toHaveURL(/[?&]q=/); // К2: the search is in the address
    await searchBox(page).fill('999000113');
    await expect(rowOf(page, 'Клиент Едно ООД')).toBeVisible();
    await expect(listRows(page)).toHaveCount(1);
    await page.reload();
    await expect(searchBox(page)).toHaveValue('999000113'); // К2: "търсенето оцелява при презареждане"
    await expect(rowOf(page, 'Клиент Едно ООД')).toBeVisible();
    await searchBox(page).fill('няма такъв');
    await expect(main(page).getByText(K.noMatch, { exact: true })).toBeVisible(); // К2
  });
});
