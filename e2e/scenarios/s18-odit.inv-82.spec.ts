// S-18 Одитът пази ключовите действия, step 3 (doc "Регресионни сценарии (E2E)"; INV-82 К13, К15): Мария adds a company
// with VAT registration and start date 01.09.2026 and changes its phone: a row for the creation and a row with only the
// phone. Step 8 is checked for these rows as well. Its own file, as the doc asks for a step added by a later task.
// Not @smoke: the audit is read from the database of the local stack. Data: a fresh workspace of Мария (the steps 1–2
// of the registration are INV-80's, in s18-odit.spec.ts).
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import {
  box, C, CARD_URL, companiesOf, companyIdFromUrl, EIK, findEik, openAddCompany, saveButton, typeDate,
} from '../support/companies';

test.skip(!isLocal, 'local stack only: the audit is read from the database');

test('S-18 Одитът пази ключовите действия: стъпка 3 (INV-82)', async ({ page, kantora, audit }) => {
  const maria = await kantora({ name: 'Мария Тестова', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-test.test' });
  let companyId = '';

  await test.step('3. Добавя фирма с ДДС регистрация и дата на старт 01.09.2026 и сменя телефона ѝ: ред за създаването и ред само с телефона', async () => {
    await page.goto(web('/'));
    await logIn(page, maria);
    await openAddCompany(page);
    await findEik(page, EIK.firmaG); // with VAT registration (the fake VIES, S-03)
    await expect(box(page, C.vatNumber)).toHaveValue(`BG${EIK.firmaG}`);
    await typeDate(page, C.vatRegisteredFrom, '01.03.2024');
    await typeDate(page, C.startDate, '01.09.2026'); // S-18 step 3
    await saveButton(page).click();
    await expect(page).toHaveURL(CARD_URL);
    companyId = companyIdFromUrl(page.url());
    await box(page, C.phone).fill('+359 2 000 0001');
    await saveButton(page).click();
    await expect.poll(async () => (await companiesOf(maria.workspaceId))[0]?.phone).toBe('+359 2 000 0001');

    const rows = (await audit.rows(maria.workspaceId)).filter((r) => r.tableName === 'companies' && r.rowId === companyId);
    const created = rows.filter((r) => r.action === 'insert');
    expect(created).toHaveLength(1); // S-18 step 3: "ред за създаването" (INV-82 К13)
    expect(created[0]?.changes).toMatchObject({ eik: EIK.firmaG, name: 'Фирма Г ЕООД', start_date: '2026-09-01' });
    const updates = rows.filter((r) => r.action === 'update');
    expect(updates).toHaveLength(1);
    const changed = Object.keys((updates[0]?.changes ?? {}) as Record<string, unknown>)
      .filter((k) => !['version', 'updated_at', 'updated_by'].includes(k));
    expect(changed).toEqual(['phone']); // S-18 step 3: "ред, в който е само телефонът"
  });

  await test.step('8. Редовете на фирмата: с Мария като автор, с нейната кантора и с часа на действието', async () => {
    const rows = (await audit.rows(maria.workspaceId)).filter((r) => r.tableName === 'companies');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows) {
      expect(r.actorUserId).toBe(maria.userId); // "с Мария като автор"
      expect(r.workspaceId).toBe(maria.workspaceId); // "с нейната кантора"
      expect(r.companyId).toBe(companyId);
      expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "с часа на действието"
    }
  });
});
