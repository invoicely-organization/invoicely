// INV-109 „UI: общи организми за списъци и менюто на фирмата“: the menu of a company and the top part of the screen in a
// real browser against the local stack: К12 (the menu and the panel „Още“ with the keyboard only, the visible focus,
// axe, no sideways scroll at 375 px), К15 (the anchor of „Банкови сметки“ shows its title without a scroll), К16 (Esc,
// a click outside), К19 (the panel „Меню“ under 768 px), К20 (one row at 1280 px; nothing else in the top part), К21
// („Кантора: {име}“ in the menu of the avatar), К22 (rows between 768 and 980 px) and К23 (the switcher opens a company
// on „Задачи“). The same in jsdom: apps/web/src/components/company-nav.test.tsx and
// apps/web/src/screens/app-layout/app-layout.test.tsx.
//
// Contract this test assumes: the menu of a company is the <nav> „Меню на фирмата“ in the top bar (role "banner"); „Още“
// and „Меню“ are buttons; a panel is a dialog named by its title with one link per row, named by the label of the row.
import type { Locator, Page } from '@playwright/test';
import { expect, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { accessToken } from '../support/registration';
import { companyIdFromUrl, createCompany, FIRMA_A, FIRMA_B } from '../support/companies';
import { focusIsVisible, scrollsSideways, seriousOrCritical } from '../support/a11y';
import { logo, menuSearch, openMenu, firmRow, switcher } from '../support/switcher';
import type { Kantora, KantoraOptions } from '../support/kantora';

test.skip(!isLocal, 'local stack only');

// The texts of the task, exactly as written there.
const M = {
  nav: 'Меню на фирмата',
  dashboard: 'Табло', // К10, К18, К19
  tasks: 'Задачи', // К10, К19, К23
  sales: 'Продажби', // К10; on since INV-219
  more: 'Още', // К10, К14
  menu: 'Меню', // К19
  bankAccounts: 'Банкови сметки', // К14, К15
  workspace: (name: string) => `Кантора: ${name}`, // К21
  logout: 'Изход', // К21
};
const MORE_ROWS = ['Данни на фирмата', 'Срокове', 'Контрагенти', 'Продукти и услуги', 'Номерация', 'Банкови сметки', 'Периоди', 'Сметкоплан']; // К14
const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };

const companyNav = (page: Page) => page.getByRole('banner').getByRole('navigation', { name: M.nav });
const panel = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const avatar = (page: Page) => page.getByRole('banner').locator('[aria-haspopup="menu"]');
const center = (b: { y: number; height: number }) => b.y + b.height / 2;

async function boxOf(locator: Locator) {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('the element has no box');
  return b;
}

// A fresh workspace „Кантора А“ with Фирма А ЕООД and Фирма Б ООД; logged in on the dashboard.
async function start(page: Page, kantora: (o?: KantoraOptions) => Promise<Kantora>): Promise<Kantora> {
  const maria = await kantora({ name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' });
  const token = await accessToken(maria.email, maria.password);
  await createCompany(token, maria.workspaceId, FIRMA_A);
  await createCompany(token, maria.workspaceId, FIRMA_B);
  await page.goto(web('/'));
  await logIn(page, maria);
  await expect(avatar(page)).toBeVisible();
  return maria;
}

// К23: the switcher on a screen outside a company opens the company on „Задачи“.
async function openFromSwitcher(page: Page, name: string): Promise<string> {
  await openMenu(page);
  await menuSearch(page).fill(name);
  await firmRow(page, name).click();
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}\/tasks$/);
  return companyIdFromUrl(page.url());
}

test('К20, К21, К23, К18: at 1280 px one row; the avatar menu holds „Кантора: …“; the switcher opens „Задачи“', async ({ page, kantora }) => {
  await page.setViewportSize(WIDE);
  await start(page, kantora);

  await test.step('К20: on the dashboard there is no menu of a company: the logo, „Всички фирми“ and the avatar', async () => {
    await expect(switcher(page)).toHaveText('Всички фирми');
    await expect(companyNav(page)).toHaveCount(0);
  });

  await test.step('К21: the menu of the avatar: my name, under it my email, „Кантора: Кантора А“ and „Изход“; no pill „Кантора: …“ on top', async () => {
    await expect(page.getByRole('banner')).not.toContainText('Кантора:');
    await avatar(page).click();
    const menu = page.getByRole('menu');
    const rows = [menu.getByText('Мария Тестова', { exact: true }), menu.getByText(/@kantora-a\.test$/), menu.getByRole('menuitem', { name: M.workspace('Кантора А'), exact: true }), menu.getByRole('menuitem', { name: M.logout, exact: true })];
    let y = -1;
    for (const row of rows) {
      await expect(row).toBeVisible();
      const b = await boxOf(row);
      expect(b.y).toBeGreaterThan(y); // one under the other, in this order
      y = b.y;
    }
    await menu.getByRole('menuitem', { name: M.workspace('Кантора А'), exact: true }).click();
    await expect(page).toHaveURL(web('/workspace'));
    await expect(companyNav(page)).toHaveCount(0); // К20: no menu of a company on „Кантора“
  });

  let idA = '';
  await test.step('К23: chosen in the switcher on „Кантора“, Фирма А ЕООД opens on „Задачи“, with „Задачи“ current', async () => {
    idA = await openFromSwitcher(page, FIRMA_A.name);
    await expect(companyNav(page).getByRole('link', { name: M.tasks, exact: true })).toHaveAttribute('aria-current', 'page');
  });

  await test.step('К20: one row, left to right: the logo, the switcher, the menu, the avatar on the right; nothing else', async () => {
    const [l, s, n, a] = await Promise.all([boxOf(logo(page)), boxOf(switcher(page)), boxOf(companyNav(page)), boxOf(avatar(page))]);
    expect(l.x + l.width).toBeLessThanOrEqual(s.x);
    expect(s.x + s.width).toBeLessThanOrEqual(n.x);
    expect(n.x + n.width).toBeLessThanOrEqual(a.x);
    for (const b of [s, n, a]) expect(Math.abs(center(b) - center(l))).toBeLessThanOrEqual(2); // one row
    const header = await boxOf(page.getByRole('banner'));
    expect(a.x + a.width).toBeGreaterThan(header.x + header.width - 120); // the avatar on the right
    const outside = await page.getByRole('banner').evaluate((banner) => {
      const nav = banner.querySelector('nav');
      return [...banner.querySelectorAll('a[href], button, input, select, textarea')]
        .filter((el) => el.getClientRects().length > 0 && (nav === null || !nav.contains(el)))
        .map((el) => el.getAttribute('aria-haspopup') ?? el.textContent?.trim());
    });
    expect(outside).toEqual(['Invoicely', 'dialog', 'menu']); // К20: no „?“, bell or theme
    const points = companyNav(page).locator('a:visible, button:visible');
    await expect(points).toHaveText([M.dashboard, M.tasks, M.sales, M.more]); // К10
  });

  await test.step('К23 (INV-90 К3): from „Данни на фирмата“ of Фирма А ЕООД the switch leads to „Данни на фирмата“ of Фирма Б ООД', async () => {
    await page.goto(web(`/c/${idA}`));
    await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Данни на фирмата' })).toBeVisible(); // INV-217 К1
    await expect(page.getByRole('main').getByText(FIRMA_A.name).first()).toBeVisible();
    await openMenu(page);
    await menuSearch(page).fill(FIRMA_B.name);
    await firmRow(page, FIRMA_B.name).click();
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
    expect(companyIdFromUrl(page.url())).not.toBe(idA);
  });

  await test.step('К18: „Табло“ in the menu and „Invoicely“ lead to /', async () => {
    await companyNav(page).getByRole('link', { name: M.dashboard, exact: true }).click();
    await expect(page).toHaveURL(web('/'));
    await page.goto(web(`/c/${idA}/periods`));
    await logo(page).click();
    await expect(page).toHaveURL(web('/'));
  });
});

test('К12, К14–К17: the menu and the panel „Още“ with the keyboard only; „Банкови сметки“ shows its title', async ({ page, kantora }) => {
  await page.setViewportSize(WIDE);
  await start(page, kantora);
  const id = await openFromSwitcher(page, FIRMA_A.name);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();

  await test.step('К12: Tab from the switcher goes through „Табло“, „Задачи“, „Продажби“ and „Още“, the focus seen on each', async () => {
    await switcher(page).focus();
    for (const name of [M.dashboard, M.tasks, M.sales, M.more]) {
      await page.keyboard.press('Tab');
      await expect(companyNav(page).getByRole(name === M.more ? 'button' : 'link', { name, exact: true })).toBeFocused();
      const seen = await focusIsVisible(page);
      expect(seen.ok, seen.what).toBe(true);
    }
  });

  await test.step('К14, К16, К12: Enter opens „Още“ on the right; Tab stays in it; axe; Esc closes it and the focus is on „Още“', async () => {
    await page.keyboard.press('Enter');
    const more = panel(page, M.more);
    await expect(more).toBeVisible();
    await expect(more.getByRole('link')).toHaveText(MORE_ROWS.map((name) => new RegExp(`^${name}`)));
    await page.waitForTimeout(400); // the slide in
    const b = await boxOf(more);
    expect(Math.abs(b.x + b.width - WIDE.width)).toBeLessThanOrEqual(1);
    const stops = await more.locator('a[href], button').count();
    for (let i = 0; i < stops + 2; i += 1) {
      await page.keyboard.press('Tab');
      expect(await more.evaluate((el) => el.contains(document.activeElement))).toBe(true); // К16
      const seen = await focusIsVisible(page);
      expect(seen.ok, seen.what).toBe(true); // К12
    }
    expect(await seriousOrCritical(page)).toEqual([]); // К12
    await page.keyboard.press('Escape');
    await expect(more).toHaveCount(0);
    await expect(companyNav(page).getByRole('button', { name: M.more, exact: true })).toBeFocused();
  });

  await test.step('К16: a click outside the panel closes it', async () => {
    await companyNav(page).getByRole('button', { name: M.more, exact: true }).click();
    await expect(panel(page, M.more)).toBeVisible();
    // The slide in: a click that comes before the panel is in place is not outside it yet, so wait for its animations.
    await panel(page, M.more).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await page.mouse.click(20, 400);
    await expect(panel(page, M.more)).toHaveCount(0);
  });

  await test.step('К15, К12: with the keyboard „Банкови сметки“ opens the card on its section: its title is seen without a scroll', async () => {
    await companyNav(page).getByRole('button', { name: M.more, exact: true }).focus();
    await page.keyboard.press('Enter');
    const row = panel(page, M.more).getByRole('link', { name: M.bankAccounts, exact: true });
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(web(`/c/${id}#bank-accounts`));
    await expect(panel(page, M.more)).toHaveCount(0);
    const title = page.getByRole('main').getByRole('heading', { name: M.bankAccounts, exact: true });
    await expect(title).toBeInViewport();
  });

  await test.step('К15, К17: every row of „Още“ in two clicks, from every section', async () => {
    const rows: [string, RegExp][] = [
      ['Срокове', new RegExp(`/c/${id}/deadlines$`)],
      ['Номерация', new RegExp(`/c/${id}/numbering$`)],
      ['Периоди', new RegExp(`/c/${id}/periods$`)],
      ['Сметкоплан', new RegExp(`/c/${id}/chart-accounts$`)],
      ['Данни на фирмата', new RegExp(`/c/${id}$`)],
    ];
    for (const [name, url] of rows) {
      await companyNav(page).getByRole('button', { name: M.more, exact: true }).click();
      await panel(page, M.more).getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(url);
      await expect(panel(page, M.more)).toHaveCount(0);
      await expect(companyNav(page).getByRole('button', { name: M.more, exact: true })).toHaveAttribute('aria-current', 'page'); // К10
    }
    await companyNav(page).getByRole('link', { name: M.tasks, exact: true }).click(); // one click
    await expect(page).toHaveURL(new RegExp(`/c/${id}/tasks$`));
  });
});

test('К19, К12: under 768 px the bar has only „Меню“; its panel holds the whole menu', async ({ page, kantora }) => {
  await page.setViewportSize(PHONE);
  await start(page, kantora);
  const id = await openFromSwitcher(page, FIRMA_A.name);

  await expect(companyNav(page).locator('a:visible, button:visible')).toHaveText([M.menu]);
  expect(await scrollsSideways(page)).toBe(false);
  await companyNav(page).getByRole('button', { name: M.menu, exact: true }).click();
  const menu = panel(page, M.menu);
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('link')).toHaveText([M.dashboard, M.tasks, M.sales, ...MORE_ROWS].map((name) => new RegExp(`^${name}`)));
  await expect(menu.getByText(M.more, { exact: true })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: M.tasks, exact: true })).toHaveAttribute('aria-current', 'page');
  await page.waitForTimeout(400); // the slide in
  const b = await boxOf(menu);
  expect(b.x + b.width).toBeLessThanOrEqual(PHONE.width + 1);
  expect(b.x).toBeGreaterThan(0); // a strip of the page stays, to click outside
  expect(await scrollsSideways(page)).toBe(false);
  expect(await seriousOrCritical(page)).toEqual([]);
  await menu.getByRole('link', { name: 'Периоди', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${id}/periods$`));
  await expect(menu).toHaveCount(0);
  expect(await scrollsSideways(page)).toBe(false);
});

test('К22: between 768 and 980 px the top part is in rows: the logo and the avatar, the switcher, the menu as one sliding strip', async ({ page, kantora }) => {
  await page.setViewportSize(WIDE);
  await start(page, kantora);
  await openFromSwitcher(page, FIRMA_A.name);
  for (const width of [768, 860, 980]) {
    await page.setViewportSize({ width, height: 900 });
    const [l, a, s, n] = await Promise.all([boxOf(logo(page)), boxOf(avatar(page)), boxOf(switcher(page)), boxOf(companyNav(page))]);
    expect(Math.abs(center(a) - center(l)), `${width}px: the avatar is on the row of the logo`).toBeLessThanOrEqual(2);
    expect(a.x, `${width}px: the avatar is on the right`).toBeGreaterThan(width / 2);
    expect(s.y, `${width}px: the switcher is under the logo`).toBeGreaterThanOrEqual(l.y + l.height);
    expect(n.y, `${width}px: the menu is under the switcher`).toBeGreaterThanOrEqual(s.y + s.height);
    expect(await companyNav(page).evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    expect(n.x + n.width).toBeLessThanOrEqual(width);
    expect(await scrollsSideways(page), `${width}px`).toBe(false);
    await expect(companyNav(page).locator('a:visible, button:visible')).toHaveText([M.dashboard, M.tasks, M.sales, M.more]);
  }
});
