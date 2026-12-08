// INV-220 "Web: нова подредба на папките, екрани без "зарежда" и по-бързо зареждане": what a person at the browser
// meets, against the local stack (the built web and the api of the PR). К2 is every other scenario of this folder; К4
// (the skeleton after 200 ms) is apps/web/src/components/section.test.tsx; К9, К10 (the size and the content of the
// build), К12, К14, К15, К16 and К18 are e2e/web-structure.test.mjs; К16 and К17 (the keys of bg.json) are
// apps/web/src/i18n/t.test.ts.
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { apiUrl, isLocal, web, webUrl } from '../support/env';
import { accessToken } from '../support/registration';
import type { LoginCredentials } from '../support/kantora';
import { createCompany, FIRMA_A } from '../support/companies';
import { accountRowOf, addOnScreen, B, createBankAccount, IBAN, section } from '../support/bank-accounts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const TASKS = 'Задачи';
const SKELETON = '[data-slot="skeleton"]';

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string }>;

// Мария with Фирма А ЕООД and its two bank accounts.
async function mariaWithTwoAccounts(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  await createBankAccount(token, companyId, { iban: IBAN.dsk, bankName: B.dsk });
  await createBankAccount(token, companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  return { ...k, token, companyId };
}

async function openCard(page: Page, who: LoginCredentials, companyId: string): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
  await page.goto(web(`/c/${companyId}`));
  await expect(accountRowOf(page, IBAN.dsk)).toBeVisible();
}

// The GET requests to the api from now on, as paths.
function apiGets(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'GET' && r.url().startsWith(`${apiUrl()}/api/v1/`)) asked.push(new URL(r.url()).pathname);
  });
  return asked;
}

// The script files of the build asked from now on.
function scripts(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(`${webUrl()}/assets/`) && new URL(r.url()).pathname.endsWith('.js')) asked.push(new URL(r.url()).pathname);
  });
  return asked;
}

// Counts from now on every moment the page has a skeleton in it.
async function watchSkeletons(page: Page): Promise<() => Promise<number>> {
  await page.evaluate((selector) => {
    const w = window as unknown as { skeletonsSeen: number };
    w.skeletonsSeen = document.querySelector(selector) === null ? 0 : 1;
    new MutationObserver(() => {
      if (document.querySelector(selector) !== null) w.skeletonsSeen += 1;
    }).observe(document.body, { childList: true, subtree: true });
  }, SKELETON);
  return () => page.evaluate(() => (window as unknown as { skeletonsSeen: number }).skeletonsSeen);
}

const tasksLink = (page: Page) => page.getByRole('navigation').getByRole('link', { name: TASKS, exact: true }).first();
const cardPaths = (companyId: string) => [
  `/api/v1/companies/${companyId}`,
  `/api/v1/companies/${companyId}/bank-accounts`,
  `/api/v1/companies/${companyId}/findings`,
  `/api/v1/companies/${companyId}/transfers`, // „Прехвърляне“ on the card
];
// The frame around the screen is on it too: its switcher of the firm lists the firms of the workspace.
const isFramePath = (path: string) => /^\/api\/v1\/workspaces\/[^/]+\/dashboard$/.test(path);

test('К1, К8: „Данни на фирмата“ of a firm with 2 bank accounts has the same section, buttons and texts; a new account is in the list right after the answer', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  await openCard(page, m, m.companyId);
  await expect(page.getByRole('heading', { name: B.cardData, exact: true })).toBeVisible();
  await expect(section(page).getByRole('heading', { name: B.section, exact: true })).toBeVisible(); // К1
  await expect(section(page).getByRole('button', { name: B.add, exact: true })).toBeVisible();
  for (const iban of [IBAN.dsk, IBAN.unicredit]) {
    await expect(accountRowOf(page, iban).getByRole('button', { name: B.edit, exact: true })).toBeVisible();
    await expect(accountRowOf(page, iban).getByRole('button', { name: B.remove, exact: true })).toBeVisible();
  }
  await expect(accountRowOf(page, IBAN.dsk)).toContainText(B.isDefault);
  await expect(accountRowOf(page, IBAN.unicredit).getByRole('button', { name: B.makeDefault, exact: true })).toBeVisible();
  await expect(accountRowOf(page, IBAN.dsk).getByRole('button', { name: B.makeDefault, exact: true })).toHaveCount(0);

  // К8: no reload between the save and the new row.
  let loads = 0;
  page.on('load', () => (loads += 1));
  await addOnScreen(page, IBAN.german, { bank: 'Commerzbank' });
  await expect(accountRowOf(page, IBAN.german)).toBeVisible();
  expect(loads).toBe(0);
});

test('К3, К5: back on „Данни на фирмата“ within the minute the data is there at once, with no skeleton and no request for it', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  await openCard(page, m, m.companyId);
  await tasksLink(page).click();
  await expect(page).toHaveURL(new RegExp(`/c/${m.companyId}/tasks$`));
  await expect(page.getByRole('heading', { name: TASKS, exact: true })).toBeVisible();

  // From here on the api answers 3 s late: what the screen shows before that comes from what the browser keeps.
  const asked = apiGets(page);
  await page.route(`${apiUrl()}/api/v1/**`, async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  const skeletons = await watchSkeletons(page);
  await page.goBack();
  await expect(accountRowOf(page, IBAN.unicredit)).toBeVisible({ timeout: 1500 }); // К3: "веднага"
  await expect(page.getByRole('heading', { name: B.cardData, exact: true })).toBeVisible({ timeout: 1500 });
  await page.waitForTimeout(500);
  expect(await skeletons()).toBe(0); // К3: "скелет не се показва"
  expect(asked.filter((p) => cardPaths(m.companyId).includes(p))).toEqual([]); // К5
});

test('К3: back on „Данни на фирмата“ after 10 minutes the kept data is there at once, with no skeleton, and is asked again in the background', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  await page.clock.install();
  await openCard(page, m, m.companyId);
  await tasksLink(page).click();
  await expect(page).toHaveURL(new RegExp(`/c/${m.companyId}/tasks$`));
  await expect(page.getByRole('heading', { name: TASKS, exact: true })).toBeVisible();

  // 10 minutes on „Задачи“: the data of the card is no longer fresh (1 minute), but it is still kept (30 minutes).
  await page.clock.runFor(10 * 60_000);
  const asked = apiGets(page);
  // The answers are held until the checks below are made: what the screen shows comes from what the browser keeps.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${apiUrl()}/api/v1/**`, async (route) => {
    await held;
    await route.continue();
  });
  const skeletons = await watchSkeletons(page);
  await page.goBack();
  await expect(accountRowOf(page, IBAN.unicredit)).toBeVisible({ timeout: 1500 }); // К3: "веднага"
  await page.clock.runFor(1000); // past the 200 ms after which a skeleton would come
  expect(await skeletons()).toBe(0); // К3: "скелет не се показва"
  await expect.poll(() => asked.includes(`/api/v1/companies/${m.companyId}/bank-accounts`)).toBe(true); // the refresh in the background
  release();
  await expect(accountRowOf(page, IBAN.dsk)).toBeVisible();
});

test('К6: back in the window within the minute nothing is asked; after more than a minute only the data of the open screen, with no skeleton', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  await page.clock.install();
  await openCard(page, m, m.companyId);
  await page.waitForLoadState('networkidle');
  const asked = apiGets(page);
  const skeletons = await watchSkeletons(page);
  const comeBack = () =>
    page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      window.dispatchEvent(new Event('focus'));
    });

  await page.clock.runFor(30_000);
  await comeBack();
  await page.waitForTimeout(700);
  // The open findings are asked by the clock (every 10 s, INV-84), not by the return to the window.
  const findingsPath = `/api/v1/companies/${m.companyId}/findings`;
  expect(asked.filter((p) => p !== findingsPath)).toEqual([]); // К6: "след по-малко от 1 минута не тръгват заявки"

  await page.clock.runFor(45_000); // 75 s after the opening
  await comeBack();
  await expect.poll(() => asked.includes(`/api/v1/companies/${m.companyId}/bank-accounts`)).toBe(true);
  await page.waitForTimeout(700);
  expect(asked.filter((p) => !cardPaths(m.companyId).includes(p) && !isFramePath(p))).toEqual([]); // "само данните на отворения екран"
  expect(await skeletons()).toBe(0); // "без скелет"
  await expect(accountRowOf(page, IBAN.dsk)).toBeVisible();
});

test('К7: the mouse held over the link „Задачи“ of a firm brings the file of the screen and its data before the click', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  await openCard(page, m, m.companyId);
  await page.waitForLoadState('networkidle');
  const files = scripts(page);
  const data = apiGets(page);
  await tasksLink(page).hover();
  await expect.poll(() => files.length).toBeGreaterThan(0); // the file of the screen
  await expect.poll(() => data.includes(`/api/v1/companies/${m.companyId}/tasks`)).toBe(true); // its data
  expect(page.url()).toBe(web(`/c/${m.companyId}`)); // no click yet
});

test('К11: the file of the modal „Нова банкова сметка“ is asked at the first „Добави сметка“, not with the screen', async ({ page, kantora }) => {
  const m = await mariaWithTwoAccounts(kantora);
  const all = scripts(page);
  await openCard(page, m, m.companyId);
  await page.waitForLoadState('networkidle');
  const before = new Set(all);
  await section(page).getByRole('button', { name: B.add, exact: true }).click();
  await expect(page.getByRole('dialog', { name: B.newTitle, exact: true })).toBeVisible();
  const atClick = all.filter((f) => !before.has(f));
  expect(atClick.length).toBeGreaterThan(0); // К11: "файлът на модала се тегли в този момент"
});

test('К13: the answer of the api to the preflight (OPTIONS) from the address of web has Access-Control-Max-Age: 600', async () => {
  const r = await fetch(`${apiUrl()}/api/v1/me`, {
    method: 'OPTIONS',
    headers: { Origin: webUrl(), 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
  });
  expect(r.status).toBe(204);
  expect(r.headers.get('access-control-allow-origin')).toBe(webUrl());
  expect(r.headers.get('access-control-max-age')).toBe('600'); // К13
});
