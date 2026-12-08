// INV-90 „Превключвам фирма от падащо меню горе“ in a real browser against the local stack: К7 (the Playwright test
// of ADR-001 §3 „смяна на фирма с отворена форма и избрани редове“), К8 (keyboard, visible focus, axe), К9 (a colleague
// removed from the workspace), К16 and К17 (the panel under the pill, not modal, inside a window of 375 px). The steps
// of S-16 and S-06 are in their own files.
// In M1 no screen of a firm has rows to select (they come with the lists of M3); the form of the card is the open
// form. The firm screens are re-created for another firm (`key={companyId}` on each route, ADR-001 §3), so the rows
// of a later list are dropped in the same way.
import type { Page } from '@playwright/test';
import { expect, logIn, test } from '../support/test';
import { firmRow as dashboardRow } from '../support/dashboard';
import { seriousOrCritical, focusIsVisible, scrollsSideways } from '../support/a11y';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { C, companyIdFromUrl, createCompany, EIK, FIRMA_A, FIRMA_B, type CompanyInput } from '../support/companies';
import { accept, call, invite, personWithoutWorkspace, tokenFor } from '../support/team';
import {
  allFirmsRow, firmRow, group, menu, MORE_FIRMS, menuSearch, namesIn, openMenu, S, switcher, unsavedQuestion,
} from '../support/switcher';

test.skip(!isLocal, 'local stack only');

const A = FIRMA_A.name;
const B = FIRMA_B.name;

// INV-217 К1, К11: the title of the card is „Данни на фирмата“; the name of the firm starts the line under it.
async function expectCardOf(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Данни на фирмата', exact: true })).toBeVisible();
  await expect(page.getByRole('main').locator('p').filter({ hasText: new RegExp(`^${name} · `) })).toBeVisible();
}

// INV-88 К26: the row of the firm in the list „Всички фирми“ opens its „Задачи“; its card is opened by its address until
// the menu of the firm (INV-109) is on the screens of a firm.
async function openCard(page: Page, name: string): Promise<void> {
  await dashboardRow(page, name).getByText(name, { exact: true }).click();
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}\/tasks$/);
  await page.goto(web(`/c/${companyIdFromUrl(page.url())}`));
  await expectCardOf(page, name);
}

test('смяна на фирма с отворена форма и избрани редове', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const token = await accessToken(maria.email, maria.password);
  await createCompany(token, maria.workspaceId, FIRMA_A);
  await createCompany(token, maria.workspaceId, FIRMA_B);
  await page.goto(web('/'));
  await logIn(page, maria);
  await openCard(page, A);

  // К7: the form of the card of Фирма А open with changes in three fields, not saved.
  await page.getByRole('textbox', { name: C.phone, exact: true }).fill('+359 2 111 1111');
  await page.getByRole('textbox', { name: C.city, exact: true }).fill('Бургас');
  await page.getByRole('textbox', { name: C.email, exact: true }).fill('nova@firma-a.test');
  await openMenu(page);
  await menuSearch(page).fill('фирма б');
  await firmRow(page, B).click();
  await unsavedQuestion(page).getByRole('button', { name: S.discard, exact: true }).click();

  // К7: in Фирма Б nothing of them: its own data in every field, no question, the menu without the old search.
  await expectCardOf(page, B);
  await expect(page.getByRole('textbox', { name: C.name, exact: true })).toHaveValue(B);
  await expect(page.getByRole('textbox', { name: C.phone, exact: true })).toHaveValue(FIRMA_B.phone ?? '');
  await expect(page.getByRole('textbox', { name: C.city, exact: true })).toHaveValue(FIRMA_B.city ?? '');
  await expect(page.getByRole('textbox', { name: C.email, exact: true })).toHaveValue(FIRMA_B.email ?? '');
  await expect(unsavedQuestion(page)).toHaveCount(0);
  await openMenu(page);
  await expect(menuSearch(page)).toHaveValue('');
});

test('К8, К16, К17: клавиатура, видим фокус и axe; панелът е под хапчето, не е модален и се събира в 375 px', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const token = await accessToken(maria.email, maria.password);
  await createCompany(token, maria.workspaceId, FIRMA_A);
  await createCompany(token, maria.workspaceId, FIRMA_B);
  // More firms than the panel holds (К17: the list scrolls inside it).
  const more: CompanyInput[] = MORE_FIRMS.map((f) => ({ ...f, startDate: '2026-11-01' }));
  for (const f of more) await createCompany(token, maria.workspaceId, f);
  await page.goto(web('/'));
  await logIn(page, maria);
  await openCard(page, A);

  // К8: Tab to the pill, Enter, the arrows, the focus seen on every stop, axe with the menu open.
  // The pill is drawn once the firms of the workspace are read (a skeleton until then, which Tab passes by).
  await expect(switcher(page)).toBeVisible();
  await page.getByRole('banner').getByRole('link', { name: S.product, exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(switcher(page)).toBeFocused();
  expect((await focusIsVisible(page)).ok).toBe(true);
  await page.keyboard.press('Enter');
  await expect(menuSearch(page)).toBeFocused();
  await expect(group(page, S.recent).getByRole('button')).toHaveCount(1);
  for (const stop of [allFirmsRow(page), firmRow(page, A), firmRow(page, B)]) {
    await page.keyboard.press('ArrowDown');
    await expect(stop).toBeFocused();
    const seen = await focusIsVisible(page);
    expect(seen.ok, seen.what).toBe(true); // К8: фокусът се вижда
  }
  expect(await seriousOrCritical(page)).toEqual([]); // К8: axe

  // К16: a white panel under the pill, its left edge under the left edge of the pill; not modal: the page behind is
  // neither dimmed nor hidden; the labels of the groups; the current firm is marked.
  const pill = await switcher(page).boundingBox();
  const panel = await menu(page).boundingBox();
  expect(pill).not.toBeNull();
  expect(panel).not.toBeNull();
  if (pill !== null && panel !== null) {
    expect(Math.abs(panel.x - pill.x)).toBeLessThanOrEqual(1);
    expect(panel.y).toBeGreaterThan(pill.y + pill.height);
  }
  await expect(menu(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(menu(page)).not.toHaveAttribute('aria-modal', 'true');
  expect(await page.getByRole('main').evaluate((m) => m.closest('[aria-hidden="true"]') === null)).toBe(true);
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].some((el) => {
    const s = getComputedStyle(el);
    return s.position === 'fixed' && el.getBoundingClientRect().width >= window.innerWidth && s.backgroundColor !== 'rgba(0, 0, 0, 0)';
  }))).toBe(false); // nothing dims the page
  await expect(group(page, S.recent)).toBeVisible();
  await expect(group(page, S.firms)).toBeVisible();
  await expect(firmRow(page, A)).toHaveAttribute('aria-current', 'true');

  // К17 at 375 px: the panel fits the window, the list scrolls inside it, the page does not scroll sideways.
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 375, height: 812 });
  await openMenu(page);
  const narrow = await menu(page).boundingBox();
  expect(narrow).not.toBeNull();
  if (narrow !== null) {
    expect(narrow.x).toBeGreaterThanOrEqual(0);
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(375);
    expect(narrow.y + narrow.height).toBeLessThanOrEqual(812);
  }
  expect(await menu(page).evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await scrollsSideways(page)).toBe(false);
  await firmRow(page, more[5]?.name ?? '').scrollIntoViewIfNeeded();
  await firmRow(page, more[5]?.name ?? '').click();
  await expect(menu(page)).toHaveCount(0); // К17: the choice closes the panel
  await expect(switcher(page)).toHaveText(more[5]?.name ?? '');
  expect(await scrollsSideways(page)).toBe(false);
});

test('К9: колега, премахнат от кантората, не вижда нито една от фирмите ѝ в менюто', async ({ page, kantora }) => {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const mariaToken = await accessToken(maria.email, maria.password);
  await createCompany(mariaToken, maria.workspaceId, FIRMA_A);
  await createCompany(mariaToken, maria.workspaceId, FIRMA_B);
  const georgi = await personWithoutWorkspace('Георги Тестов', 'georgi');
  const inv = await invite(mariaToken, maria.workspaceId, { email: georgi.email });
  expect((await accept(await tokenFor(georgi), inv.token)).status).toBeLessThan(300);

  // Георги works in Фирма А, so it is among his last opened.
  await page.goto(web('/'));
  await logIn(page, georgi);
  await openCard(page, A);
  await openMenu(page);
  expect(await namesIn(group(page, S.recent), [A, B])).toEqual([A]);
  await page.keyboard.press('Escape');

  expect((await call(mariaToken, 'DELETE', `/workspaces/${maria.workspaceId}/members/${georgi.userId}`)).status).toBeLessThan(300);
  await page.goto(web('/'));
  // As a person does, the menu is opened when the screen is there: a screen that comes takes the focus to its field
  // (INV-211 К3: „Добави първата си фирма“ for the new empty workspace of Георги), and the focus outside closes the menu.
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await openMenu(page);
  await expect(menu(page).getByText(S.noFirms, { exact: true })).toBeVisible();
  await expect(menu(page).getByText(A)).toHaveCount(0);
  await expect(menu(page).getByText(B)).toHaveCount(0);
  await expect(group(page, S.recent)).toHaveCount(0);
  await menuSearch(page).fill(EIK.firmaA);
  await expect(menu(page).getByText(S.noMatch, { exact: true })).toBeVisible();
  await expect(menu(page).getByText(A)).toHaveCount(0);
});
