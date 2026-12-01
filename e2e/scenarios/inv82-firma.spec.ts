// INV-82 "Добавям фирма по ЕИК: данните от VIES и на ръка": one test per criterion (К1–К14) against the local stack
// (the api and web of the PR, Supabase Auth, the database, the fake VIES of e2e/fixtures/vies.json). К15 is the
// scenarios S-03, S-04, S-05 (steps 1–4), S-06 (steps 1, 2, 7) and S-18 (step 3) in their own files.
// The contract these tests assume is at the top of e2e/support/companies.ts.
// INV-210 made "Добави фирма" two steps (the ЕИК with "Намери", then the data with "Запиши"): the tests below walk the
// same criteria through the new steps; where INV-210 changed what is seen (К1, К2, К5), the comment says so.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { query } from '../support/db';
import { sofia } from '../support/clock';
import { accessToken } from '../support/registration';
import type { Kantora, LoginCredentials } from '../support/kantora';
import {
  addColleague, box, C, call, CARD_URL, companiesOf, companyIdFromUrl, createCompany, EIK, errorCode, expectShown, field,
  FIRMA_A, FIRMA_B, findButton, findEik, foundValue, openAddCompany, postCompany, saveButton, searchBox, toDashboard, typeDate,
  typeEik,
} from '../support/companies';
import { firmRow } from '../support/dashboard';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

async function enter(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

// The form of К2 after the ЕИК: the VIES lookup goes through the api (GET /registry/eik/{eik}, ADR-002 §9).
async function addForm(page: Page, who: LoginCredentials): Promise<void> {
  await enter(page, who);
  await openAddCompany(page);
}

test('К1: ЕИК 175074753 (wrong check digit) shows "Невалиден ЕИК" under the field and "Намери" is not active (INV-210 К2), so "Запиши" is not reached', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await typeEik(page, EIK.invalid);
  await expect(page.getByText(C.invalidEik, { exact: true })).toBeVisible(); // К1
  await expect(findButton(page)).toBeDisabled(); // INV-210 К2: "„Намери“ не е активен"
  await expect(saveButton(page)).toHaveCount(0); // the step "Данни" with "Запиши" is not reached
  // The api refuses it as well: nothing is created.
  const token = await accessToken(maria.email, maria.password);
  const r = await postCompany(token, maria.workspaceId, { eik: EIK.invalid, name: 'Фирма А ЕООД', startDate: '2026-11-01' });
  expect(r.status).toBe(400); // К1 (ADR-002 §8: 400 invalid input)
  expect(await companiesOf(maria.workspaceId)).toHaveLength(0);
});

test('К2: a valid ЕИК of a VAT-registered company fills the name from VIES with "от VIES", the VAT number is BG + ЕИК and the VIES address is shown above the address fields (INV-210 К3: as "Адрес" of what was found)', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await findEik(page, EIK.firmaG);
  await expect(box(page, C.name)).toHaveValue('Фирма Г ЕООД'); // К2; e2e/fixtures/vies.json "BG204567893".name
  await expect(page.getByText(C.fromVies, { exact: true })).toBeVisible(); // К2: "с надпис „от VIES“"
  await expect(box(page, C.vatNumber)).toHaveValue('BG204567893'); // К2: "ДДС номерът е BG + ЕИК"
  const hint = foundValue(page, 'Адрес'); // INV-210 К3; vies.json "BG204567893".address
  await expect(hint).toHaveText('ул. Тестова 1, 1000 София');
  await expect(hint).toBeVisible(); // К2: the VIES address as a hint
  // "Какво правим": "адресът от VIES е само подсказка, а адресът на части го въвежда човекът".
  await expect(box(page, C.street)).toHaveValue('');
  await expect(box(page, C.city)).toHaveValue('');
  await expect(box(page, C.postalCode)).toHaveValue('');
  const hintBox = await hint.boundingBox();
  const streetBox = await box(page, C.street).boundingBox();
  expect(hintBox && streetBox && hintBox.y < streetBox.y).toBe(true); // К2: "над полетата за адреса"
});

test('К3: when VIES has no data, "Няма данни във VIES, въведи ги на ръка" shows and everything is saved by hand', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await findEik(page, EIK.firmaD);
  await expect(page.getByText(C.viesNoData, { exact: true })).toBeVisible(); // К3
  await expect(page.getByText(C.fromVies, { exact: true })).toHaveCount(0);
  await box(page, C.name).fill('Фирма Д ООД'); // S-04 step 2
  await box(page, C.street).fill('ул. „Тестова“'); // the table's examples
  await box(page, C.streetNo).fill('1');
  await box(page, C.city).fill('София');
  await box(page, C.postalCode).fill('1000');
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL); // К3: "записвам всичко на ръка"
  const rows = await companiesOf(maria.workspaceId);
  expect(rows.map((r) => [r.eik, r.name])).toEqual([[EIK.firmaD, 'Фирма Д ООД']]);
});

test('К4: when VIES answers with an error, "VIES не отговаря, въведи данните на ръка" shows and the form works by hand', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await findEik(page, EIK.firmaE); // vies.json "BG208456125": HTTP 500
  await expect(page.getByText(C.viesDown, { exact: true })).toBeVisible(); // К4
  await box(page, C.name).fill('Фирма Е ЕООД');
  await expect(saveButton(page)).toBeEnabled(); // К4: "формата работи на ръка"
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL);
  expect((await companiesOf(maria.workspaceId)).map((r) => r.name)).toEqual(['Фирма Е ЕООД']);
});

test('К4: when VIES does not answer within 5 seconds, "VIES не отговаря, въведи данните на ръка" shows and the form works by hand', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  const started = Date.now();
  await findEik(page, EIK.slow); // vies.json "BG209234565": answers after 8 s
  await expect(page.getByText(C.viesDown, { exact: true })).toBeVisible({ timeout: 7_500 }); // К4: "до 5 секунди"
  expect(Date.now() - started).toBeLessThan(7_500); // 5 s of the criterion plus the time of the page
  await expect(box(page, C.name)).not.toHaveValue('Фирма З ЕООД'); // the late answer is not used
  await box(page, C.name).fill('Фирма З ЕООД');
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL); // К4: "формата работи на ръка"
});

test('К5: "Намери" without ЕИК and "Запиши" without name or start date show "Задължително поле" next to the empty field and save nothing (INV-210 К8); a company without an address is created', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  let posts = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(`/workspaces/${maria.workspaceId}/companies`)) posts += 1;
  });
  await addForm(page, maria);
  await findButton(page).click(); // INV-210: the ЕИК is asked first, on its own step
  await expect(box(page, C.eik)).toHaveAccessibleDescription(new RegExp(C.required)); // К5: next to ЕИК
  await expect(saveButton(page)).toHaveCount(0);
  await findEik(page, EIK.firmaD); // VIES has no data: the name is empty
  await box(page, C.startDate).fill(''); // the default start date (the 1st of the month) removed
  await box(page, C.startDate).press('Tab');
  await saveButton(page).click();
  await expect(box(page, C.name)).toHaveAccessibleDescription(new RegExp(C.required)); // К5: next to Име
  await expect(box(page, C.startDate)).toHaveAccessibleDescription(new RegExp(C.required)); // К5: next to Дата на старт
  await expect(page.getByText(C.errorCount(2), { exact: true })).toBeVisible(); // ADR-001 §11: the summary at the top
  await page.waitForTimeout(500);
  expect(posts).toBe(0); // К5: "нищо не се записва"
  expect(await companiesOf(maria.workspaceId)).toHaveLength(0);

  const token = await accessToken(maria.email, maria.password);
  for (const missing of ['eik', 'name', 'startDate'] as const) {
    const body: Record<string, string> = { eik: EIK.firmaD, name: 'Фирма Д ООД', startDate: '2026-11-01' };
    delete body[missing];
    const r = await postCompany(token, maria.workspaceId, body);
    expect(r.status).toBe(400); // К5: the api refuses it too
    expect(errorCode(r)).toBe('VALIDATION_FAILED'); // ADR-002 §8
  }
  expect(await companiesOf(maria.workspaceId)).toHaveLength(0);

  // К5: "Когато запиша фирма без адрес, тогава тя се създава." The page is still on the step "Данни" of Фирма Д.
  await box(page, C.name).fill('Фирма Д ООД');
  await typeDate(page, C.startDate, '01.11.2026');
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL);
  expect((await companiesOf(maria.workspaceId)).map((r) => r.name)).toEqual(['Фирма Д ООД']);
});

test('К6: a valid form opens the card of the company with all the data entered and "Води се от 01.12.2026"', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await findEik(page, EIK.firmaD);
  await expect(page.getByText(C.viesNoData, { exact: true })).toBeVisible();
  // The examples of the table of "Какво правим".
  await box(page, C.name).fill('Фирма Д ООД');
  await box(page, C.vatNumber).fill('BG207345613');
  await typeDate(page, C.vatRegisteredFrom, '01.03.2024');
  await box(page, C.street).fill('ул. „Тестова“');
  await box(page, C.streetNo).fill('1');
  await box(page, C.city).fill('София');
  await box(page, C.postalCode).fill('1000');
  await box(page, C.region).fill('София-град');
  await box(page, C.phone).fill('+359 2 000 0000');
  await box(page, C.email).fill('office@firma-d.test');
  await typeDate(page, C.startDate, '01.12.2026');
  await saveButton(page).click();

  await expect(page).toHaveURL(CARD_URL); // К6: "се отваря картата на фирмата"
  await expect(page.getByText(C.keptSince('01.12.2026'), { exact: true })).toBeVisible(); // К6
  for (const [label, value] of [
    [C.name, 'Фирма Д ООД'], [C.eik, EIK.firmaD], [C.vatNumber, 'BG207345613'], [C.vatRegisteredFrom, '01.03.2024'],
    [C.street, 'ул. „Тестова“'], [C.streetNo, '1'], [C.city, 'София'], [C.postalCode, '1000'], [C.region, 'София-град'],
    [C.phone, '+359 2 000 0000'], [C.email, 'office@firma-d.test'],
  ] as const) {
    await expectShown(page, label, value); // К6: "с всички въведени данни"
  }

  const id = companyIdFromUrl(page.url());
  const token = await accessToken(maria.email, maria.password);
  const got = await call(token, 'GET', `/companies/${id}`);
  expect(got.status).toBe(200);
  expect(got.body).toMatchObject({
    eik: EIK.firmaD, name: 'Фирма Д ООД', vatNumber: 'BG207345613', vatRegisteredFrom: '2024-03-01', street: 'ул. „Тестова“',
    streetNo: '1', city: 'София', postalCode: '1000', region: 'София-град', country: 'BG', // "BG по подразбиране"
    phone: '+359 2 000 0000', email: 'office@firma-d.test', startDate: '2026-12-01',
  }); // К6 and the table of "Какво правим"
});

test('К7: an ЕИК already in my workspace is refused with "Фирмата вече е в кантората" and a link to it, and no second company is created', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const existing = await createCompany(token, maria.workspaceId, FIRMA_A);
  await addForm(page, maria);
  await findEik(page, EIK.firmaA);
  await box(page, C.name).fill('Фирма А ЕООД');
  await saveButton(page).click();
  await expect(page.getByText(C.duplicate, { exact: true })).toBeVisible(); // К7
  const link = page.locator(`a[href*="/c/${existing}"]`);
  await expect(link.first()).toBeVisible(); // К7: "и линк към нея"
  expect(await companiesOf(maria.workspaceId)).toHaveLength(1); // К7: "втора фирма не се създава"
  await link.first().click();
  await expect(page).toHaveURL(new RegExp(`/c/${existing}`)); // S-04 step 5: the card of Фирма А ЕООД
  await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible();

  const again = await postCompany(token, maria.workspaceId, { ...FIRMA_A, name: 'Фирма А ЕООД' });
  expect(again.status).toBe(409); // ADR-002 §8: "409 ... дубликат"
  expect(await companiesOf(maria.workspaceId)).toHaveLength(1);
});

test('К8: the same ЕИК in another workspace is saved and the form says nothing about the other workspace', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora(IVAN);
  await addForm(page, ivan);
  await findEik(page, EIK.firmaA);
  await box(page, C.name).fill('Фирма А ЕООД');
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL); // К8: "записът минава"
  await expect(page.getByText(C.duplicate)).toHaveCount(0); // К8: "не казва нищо за другата кантора"
  await expect(page.getByText('Кантора А')).toHaveCount(0);
  expect((await companiesOf(ivan.workspaceId)).map((r) => r.eik)).toEqual([EIK.firmaA]);
  expect((await companiesOf(maria.workspaceId)).map((r) => r.eik)).toEqual([EIK.firmaA]);
});

test('К9: a new phone saved on the card is there after a reload', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  const id = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expect(box(page, C.phone)).toHaveValue('+359 2 000 0000'); // FIRMA_A.phone
  await box(page, C.phone).fill('+359 2 000 0001'); // S-03 step 6
  await saveButton(page).click();
  await expect.poll(async () => (await companiesOf(maria.workspaceId))[0]?.phone).toBe('+359 2 000 0001');
  await page.reload();
  await expect(box(page, C.phone)).toHaveValue('+359 2 000 0001'); // К9: "след презареждане е новият телефон"
});

test('К10: a save over a change a colleague made meanwhile gets 409 and the conflict dialog with the colleague, the time and "Твоите промени не са записани.", and the colleague\'s change stays', { tag: '@clock' }, async ({ page, kantora, clock }) => {
  const maria = await kantora(MARIA);
  const georgi = await addColleague(maria, 'Георги Тестов', 'georgi');
  const id = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expect(box(page, C.phone)).toHaveValue('+359 2 000 0000'); // Мария sees version 1

  await clock.set(sofia('2026-11-30T14:05')); // the colleague's change is at 14:05 (ADR-001 §11 example)
  const gToken = await accessToken(georgi.email, georgi.password);
  const current = await call(gToken, 'GET', `/companies/${id}`);
  const changed = await call(gToken, 'PATCH', `/companies/${id}`, { phone: '+359 2 000 0002', version: field<number>(current, 'version') });
  expect(changed.status).toBe(200);

  const patch = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/companies/${id}`));
  await box(page, C.phone).fill('+359 2 000 0003');
  await saveButton(page).click();
  const res = await patch;
  expect(res.status()).toBe(409); // К10 (ADR-002 §8)
  expect(((await res.json()) as { error?: { code?: string } }).error?.code).toBe('VERSION_CONFLICT');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Георги Тестов'); // К10: "с името на колегата"
  await expect(dialog).toContainText('14:05'); // К10: "часа"
  await expect(dialog).toContainText(C.notYours); // К10: "Твоите промени не са записани."
  expect((await companiesOf(maria.workspaceId))[0]?.phone).toBe('+359 2 000 0002'); // К10: "неговата промяна не се губи"
});

test('К11: "Запиши" pressed twice fast creates one company; the same Idempotency-Key twice gives the same company', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addForm(page, maria);
  await findEik(page, EIK.firmaG);
  await expect(box(page, C.name)).toHaveValue('Фирма Г ЕООД');
  await saveButton(page).dblclick();
  await expect(page).toHaveURL(CARD_URL);
  await page.waitForTimeout(1_000);
  expect(await companiesOf(maria.workspaceId)).toHaveLength(1); // К11: "се създава една фирма"

  const token = await accessToken(maria.email, maria.password);
  const key = randomUUID();
  const [a, b] = await Promise.all([postCompany(token, maria.workspaceId, FIRMA_B, key), postCompany(token, maria.workspaceId, FIRMA_B, key)]);
  const c = await postCompany(token, maria.workspaceId, FIRMA_B, key);
  for (const r of [a, b, c]) expect(r.status).toBe(201); // ADR-002 §8: the same key and body return the recorded answer
  expect(new Set([a, b, c].map((r) => field<string>(r, 'id'))).size).toBe(1);
  expect(await companiesOf(maria.workspaceId)).toHaveLength(2); // К11
  const noKey = await call(token, 'POST', `/workspaces/${maria.workspaceId}/companies`, { ...FIRMA_A });
  expect(noKey.status).toBe(400);
  expect(errorCode(noKey)).toBe('IDEMPOTENCY_KEY_REQUIRED'); // ADR-002 §8
});

test('К12: every member of my workspace sees the new company; a user of another workspace sees "Нямаш достъп до тази фирма" at its address', async ({ page, browser, kantora }) => {
  const maria = await kantora(MARIA);
  const georgi = await addColleague(maria, 'Георги Тестов', 'georgi');
  const id = await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  const ivan = await kantora(IVAN);

  // ADR-004 "Регистрация и фирми" т. 3: in the same transaction access `accountant` for the creator and every member.
  const access = await query<{ userId: string; role: string }>(
    'select user_id::text as "userId", role from app.company_access where company_id = $1 and revoked_at is null order by user_id',
    [id],
  );
  expect(access.map((a) => a.userId).sort()).toEqual([maria.userId, georgi.userId].sort());
  for (const a of access) expect(a.role).toBe('accountant');

  expect((await call(await accessToken(georgi.email, georgi.password), 'GET', `/companies/${id}`)).status).toBe(200); // К12
  await enter(page, georgi);
  await expect(page.getByText('Фирма А ЕООД').first()).toBeVisible(); // К12: "всеки член ... я вижда"

  const ivanToken = await accessToken(ivan.email, ivan.password);
  expect((await call(ivanToken, 'GET', `/companies/${id}`)).status).toBe(403); // ADR-002 §8: 403 no access to the company
  expect((await call(ivanToken, 'PATCH', `/companies/${id}`, { phone: '+359 2 999 9999', version: 1 })).status).toBe(403);
  const other = await browser.newContext();
  try {
    const p = await other.newPage();
    await enter(p, ivan);
    await p.goto(web(`/c/${id}`));
    await expect(p.getByText(C.noAccess, { exact: true })).toBeVisible(); // К12
    await expect(p.getByText('Фирма А ЕООД')).toHaveCount(0); // S-06 step 2: "нищо от данните ѝ не се вижда"
    await expect(p.getByText(EIK.firmaA)).toHaveCount(0);
  } finally {
    await other.close();
  }
  expect((await companiesOf(maria.workspaceId))[0]?.phone).toBe('+359 2 000 0000');
});

test('К13: every creation and every change of a company is in the audit: who, when and which fields', async ({ kantora }) => {
  const maria: Kantora = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const id = await createCompany(token, maria.workspaceId, FIRMA_A);
  const v1 = field<number>(await call(token, 'GET', `/companies/${id}`), 'version');
  const p1 = await call(token, 'PATCH', `/companies/${id}`, { phone: '+359 2 000 0001', version: v1 });
  expect(p1.status).toBe(200);
  const p2 = await call(token, 'PATCH', `/companies/${id}`, { city: 'Пловдив', postalCode: '4000', version: field<number>(p1, 'version') });
  expect(p2.status).toBe(200);

  const rows = await query<{ action: string; actor: string | null; at: string; changes: Record<string, unknown> }>(
    `select action, actor_user_id::text as actor, at::text as at, changes from app.audit_log
      where table_name = 'companies' and row_id = $1 order by at, id`,
    [id],
  );
  const inserts = rows.filter((r) => r.action === 'insert');
  expect(inserts).toHaveLength(1); // К13: "всяко създаване"
  expect(inserts[0]?.changes).toMatchObject({ eik: EIK.firmaA, name: 'Фирма А ЕООД' }); // К13: "кои полета"
  const updates = rows.filter((r) => r.action === 'update');
  expect(updates).toHaveLength(2); // К13: "всяка промяна"
  // Only the fields the person changed; the technical columns of every update (version, updated_*) aside.
  const business = (c: Record<string, unknown>) => Object.keys(c).filter((k) => !['version', 'updated_at', 'updated_by'].includes(k)).sort();
  expect(business(updates[0]?.changes ?? {})).toEqual(['phone']); // S-18 step 3: "ред, в който е само телефонът"
  expect(updates[0]?.changes['phone']).toEqual(['+359 2 000 0000', '+359 2 000 0001']); // old, new
  expect(business(updates[1]?.changes ?? {})).toEqual(['city', 'postal_code']);
  for (const r of rows) {
    expect(r.actor).toBe(maria.userId); // К13: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // К13: "кога"
  }
});

test('К14: "/" lists the companies with name and ЕИК, finds them by a part of the name in any case ("фирма а") or by ЕИК, and says "Още нямаш фирми" when there are none', async ({ page, kantora }) => {
  const empty = await kantora(MARIA);
  await enter(page, empty);
  await toDashboard(page); // INV-211 К8: the login of a workspace without companies lands on "Добави първата си фирма"
  await expect(page.getByText(C.noCompanies, { exact: true })).toBeVisible(); // К14: "Без фирми пише „Още нямаш фирми“"

  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  await createCompany(token, maria.workspaceId, FIRMA_A);
  await createCompany(token, maria.workspaceId, FIRMA_B);
  const second = await page.context().browser()?.newContext();
  if (!second) throw new Error('no browser');
  try {
    const p = await second.newPage();
    await enter(p, maria);
    await expect(p.getByText('Фирма А ЕООД').first()).toBeVisible(); // К14: "с име и ЕИК"
    await expect(p.getByText(EIK.firmaA).first()).toBeVisible();
    await expect(p.getByText('Фирма Б ООД').first()).toBeVisible();
    await expect(p.getByText(EIK.firmaB).first()).toBeVisible();
    await expect(p.getByText(C.noCompanies)).toHaveCount(0);

    // Since INV-88 the dashboard names companies also in „Днес“ and „Следващите 7 дни“, which the search does not filter
    // (prototype A1-tablo--tarsene.png): the search is checked on the list „Всички фирми“.
    await searchBox(p).fill('фирма а'); // К14: "без значение главни или малки букви („фирма а“)"
    await expect(firmRow(p, 'Фирма А ЕООД')).toBeVisible();
    await expect(firmRow(p, 'Фирма Б ООД')).toHaveCount(0);

    await searchBox(p).fill(EIK.firmaB); // К14: "или по ЕИК"
    await expect(firmRow(p, 'Фирма Б ООД')).toBeVisible();
    await expect(firmRow(p, 'Фирма А ЕООД')).toHaveCount(0);
  } finally {
    await second.close();
  }
});
