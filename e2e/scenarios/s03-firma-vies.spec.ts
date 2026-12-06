// S-03 Добавям фирма по ЕИК с данните от VIES (doc "Регресионни сценарии (E2E)"; INV-82 К15; the steps 1 to 5 are the
// ones of INV-210 К9: first the ЕИК and "Намери", then the data; step 1 by INV-211 К8: the login lands on "Добави
// първата си фирма" and "Към таблото" leads to "Още нямаш фирми"). Data: seed "Кантора А"
// without companies; the fake VIES gives Фирма Г (e2e/fixtures/vies.json "BG204567893"). Today in the stack is
// 30.11.2026, so the start date of the form is 01.11.2026 (task table: "по подразбиране 1-во число на текущия месец").
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import {
  box, C, CARD_URL, companiesOf, EIK, expectShown, findButton, findEik, foundValue, openAddCompany, saveButton, toDashboard,
  typeEik,
} from '../support/companies';
import { firmRow } from '../support/dashboard';
import { toast } from '../support/transfers';

test.skip(!isLocal, 'local stack only');

test('S-03 Добавям фирма по ЕИК с данните от VIES', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });

  await test.step('1. Влизам като Мария: „Добави първата си фирма“; „Към таблото“: „Още нямаш фирми“; натискам „Добави фирма“ и виждам само „ЕИК“ и „Намери“ (INV-211 К8)', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await toDashboard(page); // INV-211 К3, К8: "Добави първата си фирма", then "Към таблото"
    await expect(page.getByText(C.noCompanies, { exact: true })).toBeVisible(); // INV-82 К14; INV-211 К5
    await openAddCompany(page);
    await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(1); // INV-210 К1: only "ЕИК"
    await expect(findButton(page)).toBeVisible(); // INV-210 К1
    await expect(saveButton(page)).toHaveCount(0);
  });

  await test.step('2. ЕИК 175074753: „Невалиден ЕИК“; „Намери“ не е активен', async () => {
    await typeEik(page, EIK.invalid);
    await expect(page.getByText(C.invalidEik, { exact: true })).toBeVisible(); // INV-210 К2
    await expect(findButton(page)).toBeDisabled(); // INV-210 К2
  });

  await test.step('3. ЕИК-ът на Фирма Г и „Намери“: „Намерихме фирмата във VIES.“, „Фирма: Фирма Г ЕООД“ и „ДДС: регистрирана по ЗДДС“', async () => {
    await findEik(page, EIK.firmaG);
    await expect(page.getByText(C.found, { exact: true })).toBeVisible(); // INV-210 К3
    await expect(foundValue(page, 'Фирма')).toHaveText('Фирма Г ЕООД'); // INV-210 К3
    await expect(foundValue(page, 'Адрес')).toHaveText('ул. Тестова 1, 1000 София'); // INV-210 К3
    await expect(foundValue(page, 'ДДС')).toHaveText(C.vatRegistered); // INV-210 К3
    await expect(box(page, C.name)).toHaveValue('Фирма Г ЕООД'); // INV-82 К2
    await expect(page.getByText(C.fromVies, { exact: true })).toBeVisible(); // INV-82 К2
    await expect(box(page, C.vatNumber)).toHaveValue(`BG${EIK.firmaG}`); // INV-82 К2
  });

  await test.step('4. Изтривам името и натискам „Запиши“: до името „Задължително поле“; фирма не се създава', async () => {
    await box(page, C.name).fill('');
    await saveButton(page).click();
    await expect(box(page, C.name)).toHaveAccessibleDescription(new RegExp(C.required)); // К5: next to the name
    await expect(page.getByText(C.errorCount(1), { exact: true })).toBeVisible(); // only the name is empty (ADR-001 §11)
    expect(await companiesOf(maria.workspaceId)).toHaveLength(0); // К5
  });

  await test.step('5. Името, адресът и „Запиши“ два пъти бързо: „Фирма Г ЕООД е добавена.“, картата с данните и „Води се от 01.11.2026“, една фирма', async () => {
    await box(page, C.name).fill('Фирма Г ЕООД');
    await box(page, C.street).fill('ул. Тестова');
    await box(page, C.streetNo).fill('1');
    await box(page, C.city).fill('София');
    await box(page, C.postalCode).fill('1000');
    await saveButton(page).dblclick();
    await expect(page.getByText(C.added('Фирма Г ЕООД'), { exact: true })).toBeVisible(); // INV-210 К6
    await expect(page).toHaveURL(CARD_URL); // К6; INV-210 К7: the card, until "Документи" is in the menu of the company
    await expect(page.getByText(C.keptSince('01.11.2026'), { exact: true })).toBeVisible(); // S-03 step 5 (К6)
    for (const [label, value] of [
      [C.name, 'Фирма Г ЕООД'], [C.eik, EIK.firmaG], [C.vatNumber, `BG${EIK.firmaG}`], [C.street, 'ул. Тестова'],
      [C.streetNo, '1'], [C.city, 'София'], [C.postalCode, '1000'],
    ] as const) {
      await expectShown(page, label, value); // К6
    }
    expect(await companiesOf(maria.workspaceId)).toHaveLength(1); // К11
  });

  await test.step('6. Телефон „+359 2 000 0001“, „Запиши“: долу „Промените са записани.“; след презареждане новият телефон', async () => {
    await box(page, C.phone).fill('+359 2 000 0001');
    await saveButton(page).click();
    await expect(toast(page, 'Промените са записани.')).toBeVisible(); // INV-217 К2
    await expect.poll(async () => (await companiesOf(maria.workspaceId))[0]?.phone).toBe('+359 2 000 0001');
    await page.reload();
    await expect(box(page, C.phone)).toHaveValue('+359 2 000 0001'); // К9
  });

  await test.step('7. Отварям /: един ред „Фирма Г ЕООД“ с ЕИК-а ѝ', async () => {
    await page.goto(web('/'));
    // INV-88: „Следващите 7 дни“ also names the company (its deadlines), so the one row is counted in the list.
    await expect(firmRow(page, 'Фирма Г ЕООД')).toHaveCount(1); // К11, К14
    await expect(firmRow(page, 'Фирма Г ЕООД')).toContainText(EIK.firmaG); // К14
  });
});
