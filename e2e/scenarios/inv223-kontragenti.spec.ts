// INV-223 "Добавям контрагент: от ЕИК до картата му": what only a real browser against the real api shows, besides the
// scenarios S-30 and S-31: К1 on staging (@smoke, read only), К12 (a change by a colleague meanwhile), К13 (another
// workspace), К14 is a part without a screen yet (its test is in apps/web), К15 and К16 (one orange button, the
// keyboard, the visible focus, axe).
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { addColleague, createCompany, FIRMA_A, FIRMA_B, FIRMA_V, workspaceIdOf } from '../support/companies';
import { createCounterparty, KLIENT_DVE, KLIENT_EDNO, KUNDE, patchCounterparty, PERSON } from '../support/counterparties';
import { focusIsVisible, focusedLabel, seriousOrCritical } from '../support/a11y';
import { addLink, box, cardUrl, K, kantoraProdazhbi, listRows, listUrl, main, newUrl, openFromMore, saveButton, title } from '../support/counterparty-screens';

// The orange buttons of the page: the colour of the main action is the token `primary` of the theme.
async function orangeButtons(page: import('@playwright/test').Page): Promise<string[]> {
  return main(page).locator('[data-slot="button"]').evaluateAll((all) => {
    const probe = document.createElement('div');
    probe.className = 'bg-primary';
    document.body.append(probe);
    const orange = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return all.filter((b) => getComputedStyle(b).backgroundColor === orange).map((b) => (b.textContent ?? '').trim());
  });
}

test('К1: „Контрагенти“ на staging: от „Още“ се отваря списъкът или „Още няма контрагенти“, с „Добави контрагент“', { tag: '@smoke' }, async ({ page, account }) => {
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
  await openFromMore(page); // К1: the row „Контрагенти“ of „Още“ is on
  await expect(main(page).getByText(FIRMA_A.name, { exact: true })).toBeVisible(); // К15: the muted line
  await expect(addLink(page)).toBeVisible(); // К1
  await expect(main(page).getByText(K.empty, { exact: true }).or(listRows(page).first())).toBeVisible(); // К1 or К2
  await addLink(page).click(); // К3: reads only, nothing is saved
  await expect(title(page, K.newTitle)).toBeVisible();
  await expect(box(page, K.eik)).toBeVisible();
  await expect(saveButton(page)).toBeDisabled();
});

test('К12: a colleague changes the counterparty meanwhile: „Контрагентът е променен от … в …. Твоите промени не са записани.“ and my text stays', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  // The colleague is in the workspace before the company is made, so he has access to it.
  const maria = await kantora({ name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' });
  const georgi = await addColleague(maria, 'Георги Тестов', 'georgi');
  const token = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(token, maria.workspaceId, FIRMA_A);
  const edno = await createCounterparty(token, firmaA, KLIENT_EDNO);
  await page.goto(web('/'));
  await logIn(page, maria);
  await expect(page.getByText(FIRMA_A.name).first()).toBeVisible();

  await page.goto(cardUrl(firmaA, edno.id));
  await expect(title(page, 'Клиент Едно ООД')).toBeVisible();
  await box(page, K.city).fill('Варна');

  const theirs = await patchCounterparty(await accessToken(georgi.email, georgi.password), firmaA, edno.id, { street: 'ул. Нова', version: edno.version });
  expect(theirs.status).toBe(200);

  await saveButton(page).click();
  await expect(main(page).getByText(/^Контрагентът е променен от Георги Тестов в \d{2}:\d{2}\. Твоите промени не са записани\.$/)).toBeVisible(); // К12
  await expect(box(page, K.city)).toHaveValue('Варна'); // К12: "въведеното не се губи"
  await expect(page.getByRole('dialog')).toHaveCount(0); // К15: no dialog

  await saveButton(page).click(); // my change over the new version
  await expect(page.getByText(K.saved, { exact: true }).first()).toBeVisible(); // К12
  await page.reload();
  await expect(box(page, K.city)).toHaveValue('Варна');
  await expect(box(page, K.street)).toHaveValue('ул. Нова'); // the change of the colleague is kept
});

test('К13: Иван от Кантора Б отваря по адрес списъка, „Нов контрагент“ и карта на Фирма А: „Нямаш достъп до тази фирма“', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const maria = await kantora({ name: 'Кантора Продажби', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-prodazhbi.test' });
  const mariaToken = await accessToken(maria.email, maria.password);
  const firmaA = await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  const edno = await createCounterparty(mariaToken, firmaA, KLIENT_EDNO);
  const ivan = await kantora({ name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' });
  await createCompany(await accessToken(ivan.email, ivan.password), ivan.workspaceId, FIRMA_V);
  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(page.getByText(FIRMA_V.name).first()).toBeVisible();

  for (const address of [listUrl(firmaA), newUrl(firmaA), cardUrl(firmaA, edno.id)]) {
    await page.goto(address);
    await expect(main(page).getByText(K.noAccess, { exact: true })).toBeVisible(); // К13
    await expect(main(page).getByRole('link', { name: 'Към таблото', exact: true })).toBeVisible(); // К13
    await expect(page.getByText('Клиент Едно ООД')).toHaveCount(0);
    await expect(page.getByText(FIRMA_A.name)).toHaveCount(0);
    await expect(main(page).getByRole('textbox')).toHaveCount(0);
  }
});

test('К15, К16: the list and the form with the keyboard only: the focus is seen, every field has a label, one orange button, axe has no serious or critical violation', async ({ page, kantora }) => {
  test.skip(!isLocal, 'local stack only');
  const { token, firmaA } = await kantoraProdazhbi(page, kantora);
  for (const c of [KLIENT_EDNO, KLIENT_DVE, KUNDE, PERSON]) await createCounterparty(token, firmaA, c);

  await test.step('The list: Tab reaches „Добави контрагент“, the search and a row; Enter on the row opens its card', async () => {
    await page.goto(listUrl(firmaA));
    await expect(listRows(page)).toHaveCount(4);
    expect(await seriousOrCritical(page)).toEqual([]); // К16
    expect(await orangeButtons(page)).toEqual([K.add]); // К15
    await addLink(page).focus();
    expect((await focusIsVisible(page)).ok).toBe(true); // К16
    await page.keyboard.press('Tab');
    expect(await focusedLabel(page)).toBe(K.search);
    expect((await focusIsVisible(page)).ok).toBe(true);
    await page.keyboard.press('Tab');
    await expect(listRows(page).first()).toBeFocused();
    expect((await focusIsVisible(page)).ok).toBe(true);
    await page.keyboard.press('Enter');
    await expect(title(page, 'Иван Тестов')).toBeVisible(); // К2: the first by name
    expect(await seriousOrCritical(page)).toEqual([]); // the card
    expect(await orangeButtons(page)).toEqual([K.save]); // К15
  });

  await test.step('The form: typed and saved with the keyboard only; every field the focus stops on has a label', async () => {
    await page.goto(newUrl(firmaA));
    await expect(box(page, K.eik)).toBeVisible();
    expect(await seriousOrCritical(page)).toEqual([]); // only „ЕИК“
    await box(page, K.eik).focus();
    await page.keyboard.type('999000145'); // no data in VIES: the details open by themselves
    await expect(main(page).getByText(K.viesNoData, { exact: true })).toBeVisible();
    expect(await seriousOrCritical(page)).toEqual([]); // the details open
    expect(await orangeButtons(page)).toEqual([K.save]); // К15

    const seen: string[] = [];
    await main(page).getByRole('group', { name: K.type, exact: true }).getByRole('button').first().focus();
    for (let i = 0; i < 30; i += 1) {
      const label = await focusedLabel(page);
      const look = await focusIsVisible(page);
      expect(look.ok, `the focus is not seen on ${look.what}`).toBe(true); // К16
      expect(label, `no label on ${look.what}`).not.toBe(''); // К16
      seen.push(label);
      if (label === K.save) break;
      if (label === K.name) await page.keyboard.type('Клиент Три ЕООД');
      await page.keyboard.press('Tab');
    }
    for (const label of [K.eik, K.vatNumber, K.name, 'Име на латиница', K.street, K.streetNumber, K.city, K.postalCode, K.iban, K.addIban, 'Свързано лице', K.save]) {
      expect(seen, `the focus did not reach „${label}“`).toContain(label);
    }
    await page.keyboard.press('Enter'); // „Запиши“
    await expect(title(page, 'Клиент Три ЕООД')).toBeVisible();
  });
});
