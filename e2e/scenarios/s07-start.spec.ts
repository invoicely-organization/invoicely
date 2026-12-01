// S-07 Новата фирма тръгва от датата на старт (doc "Регресионни сценарии (E2E)"; INV-83 К16). Data: seed "Кантора А"
// without companies; today is 30.11.2026 (the start of the local stack clock). Not @smoke: it writes and checks dates.
// The contract is at the top of e2e/support/periods.ts.
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { box, C, CARD_URL, companyIdFromUrl, EIK, findEik, openAddCompany, saveButton, typeDate } from '../support/companies';
import {
  accountRow, expectStackToday, monthRow, monthShown, openSection, P, periodsPath,
} from '../support/periods';

test.skip(!isLocal, 'local stack only');

test('S-07 Новата фирма тръгва от датата на старт', async ({ page, kantora }) => {
  await expectStackToday(); // "днес е 30.11.2026"
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  let companyId = '';

  await test.step('1. Влизам като Мария, натискам „Добави фирма“, въвеждам ЕИК-а на Фирма Д и „Намери“: „Дата на старт“ е 01.11.2026', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await openAddCompany(page);
    await findEik(page, EIK.firmaD); // INV-210: the fields are on the step "Данни"; the fake VIES has no data
    await expect(box(page, C.startDate)).toHaveValue('01.11.2026'); // INV-83 К1
  });

  await test.step('2. Дата на старт 01.01.2027, после 01.12.2025: двете съобщения; „Запиши“ не е активен', async () => {
    await typeDate(page, C.startDate, '01.01.2027');
    await expect(page.getByText(P.tooLate, { exact: true })).toBeVisible(); // К9
    await expect(saveButton(page)).toBeDisabled(); // К9
    await typeDate(page, C.startDate, '01.12.2025');
    await expect(page.getByText(P.tooEarly, { exact: true })).toBeVisible(); // К9
    await expect(saveButton(page)).toBeDisabled(); // К9
  });

  await test.step('3. Дата на старт 01.09.2026 и „Регистрирана на“ 15.09.2026: „Не може да е след датата на старт“', async () => {
    await typeDate(page, C.startDate, '01.09.2026');
    await typeDate(page, P.registeredOn, '15.09.2026');
    await expect(page.getByText(P.registeredAfter, { exact: true })).toBeVisible(); // К10
  });

  await test.step('4. Махам „Регистрирана на“, попълвам името на ръка (ЕИК-ът е от стъпка 1), „Запиши“, „Периоди“: 09.2026 до 12.2026, двата вида, „отворен“; година 2026 от 01.01.2026 до 31.12.2026', async () => {
    await box(page, P.registeredOn).fill('');
    await box(page, P.registeredOn).press('Tab');
    await box(page, C.name).fill('Фирма Д ООД');
    await saveButton(page).click();
    await expect(page).toHaveURL(CARD_URL);
    companyId = companyIdFromUrl(page.url());
    await openSection(page, P.periods);
    for (const ym of ['2026-09', '2026-10', '2026-11', '2026-12']) {
      await expect(monthRow(page, ym, P.accounting)).toBeVisible(); // К2
      await expect(monthRow(page, ym, P.vat)).toBeVisible(); // К2
    }
    await expect(monthShown(page, '2026-08')).toHaveCount(0);
    await expect(monthShown(page, '2027-01')).toHaveCount(0);
    await expect(page.getByText('01.01.2026').first()).toBeVisible(); // К3
    await expect(page.getByText('31.12.2026').first()).toBeVisible(); // К3
  });

  await test.step('5. „Сметкоплан“: 503 „Разплащателна сметка в основна валута“, активна; без бутони за промяна', async () => {
    await page.goto(web(`/c/${companyId}`));
    await openSection(page, P.chart);
    const row = accountRow(page, '503', 'Разплащателна сметка в основна валута');
    await expect(row).toBeVisible(); // К5
    await expect(row).toContainText(P.kind.active ?? 'активна'); // К5
    const writes = /(добави (под)?сметка|промени|редактирай|скрий|архив|изтрий|нова сметка)/i;
    await expect(page.getByRole('button', { name: writes })).toHaveCount(0); // К14
  });

  await test.step('6. На картата датата на старт 01.07.2026 и „Запиши“: „Промените са записани.“; месеците започват от 07.2026', async () => {
    await page.goto(web(`/c/${companyId}`));
    await typeDate(page, C.startDate, '01.07.2026');
    await saveButton(page).click();
    // INV-217 К2: the save has ended when its toast is there; only then the page is left (a PATCH still on its way is
    // cut off by the navigation).
    await expect(page.locator('[data-sonner-toast]', { hasText: 'Промените са записани.' })).toBeVisible();
    await expect(box(page, C.startDate)).toHaveValue('01.07.2026');
    await page.goto(web(periodsPath(companyId)));
    await expect(monthRow(page, '2026-07', P.accounting)).toBeVisible(); // К7
    await expect(monthShown(page, '2026-06')).toHaveCount(0);
  });

  await test.step('7. Датата на старт 01.10.2026 и „Запиши“: „Промените са записани.“; 09.2026 и по-ранните ги няма', async () => {
    await page.goto(web(`/c/${companyId}`));
    await typeDate(page, C.startDate, '01.10.2026');
    await saveButton(page).click();
    // INV-217 К2: the save has ended when its toast is there; only then the page is left (a PATCH still on its way is
    // cut off by the navigation).
    await expect(page.locator('[data-sonner-toast]', { hasText: 'Промените са записани.' })).toBeVisible();
    await expect(box(page, C.startDate)).toHaveValue('01.10.2026');
    await page.goto(web(periodsPath(companyId)));
    await expect(monthRow(page, '2026-10', P.accounting)).toBeVisible(); // К7
    for (const ym of ['2026-07', '2026-08', '2026-09']) await expect(monthShown(page, ym)).toHaveCount(0); // К7
  });
});
