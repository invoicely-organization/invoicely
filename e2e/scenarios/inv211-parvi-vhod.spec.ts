// INV-211 "Вход и първи вход: „Създай профил“ и „Добави първата си фирма“": the criteria in a real browser against the
// real local stack (Supabase Auth with the mailbox, the api, the fake VIES). К9 (the keyboard, the visible focus, axe,
// 375 px) and the places on the screen of К10 and К11 can be checked only here; К1–К7 once more against the real Auth and
// api. The same criteria in jsdom: apps/web/src/app/create-profile.test.tsx (К1, К2, К10) and
// apps/web/src/screens/first-company/first-company-screen.test.tsx (К3–К7, К11). К8 is the steps of S-02 and S-03.
import type { Locator, Page } from '@playwright/test';
import { avatarMenu, expect, loggedIn, loginForm, logIn, logOut, test } from '../support/test';
import { focusedLabel, focusIsVisible, scrollsSideways, seriousOrCritical } from '../support/a11y';
import { isLocal, web } from '../support/env';
import { newPassword, uniqueEmail, type LoginCredentials } from '../support/kantora';
import {
  accessToken, expectWorkspaceInAvatarMenu, MARIA_NAME, openRegistration, R, register, registrationForm,
} from '../support/registration';
import { C, CARD_URL, companiesOf, createCompany, EIK, findEik, FIRMA_A, saveButton, toDashboard } from '../support/companies';

test.skip(!isLocal, 'local stack only: registers new people and makes workspaces');

// Мария Тестова of S-02 and S-03, with a workspace of her own name, as after the registration.
const MARIA = { name: MARIA_NAME, fullName: MARIA_NAME, emailLocal: 'maria', emailDomain: 'kantora-test.test' };

// Texts of the task, exactly as written there.
const T = {
  createProfile: 'Създай профил', // К1, К10
  login: 'Вход', // К10
  toLogin: 'Имам акаунт: към входа', // К10
  product: 'Invoicely', // К10: the logo
  firstTitle: 'Добави първата си фирма', // К3, К11
  lead: 'Въведи ЕИК. Името и адресът идват от VIES.', // К11
  toDashboard: 'Към таблото', // К3, К5, К11
  dashboardTitle: 'Табло', // К5, К6: the dashboard (its title since INV-88 К18; was „Фирми“)
  logout: 'Изход', // К7
  oldLink: 'Регистрация', // К1
  oldSubmit: 'Регистрирай се', // К1
} as const;

function firstScreen(page: Page): Locator {
  return page.getByRole('heading', { level: 1, name: T.firstTitle, exact: true });
}

async function logInto(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error(`no box for ${locator.toString()}`);
  return b;
}

// The colour a class of the theme gives (a probe element with that class), to compare with what the screen shows.
async function colourOf(page: Page, cls: string, property: 'backgroundColor' | 'color'): Promise<string> {
  return page.evaluate(
    ([c, p]) => {
      const probe = document.createElement('div');
      probe.className = c;
      document.body.append(probe);
      const value = getComputedStyle(probe)[p];
      probe.remove();
      return value;
    },
    [cls, property] as const,
  );
}

// The names of the buttons and links in <main> painted in the main (orange) colour of the theme. The pointer is moved
// off the page first: a button under it (where "Вход" was clicked) shows its hover colour.
async function orangeInMain(page: Page): Promise<string[]> {
  await page.mouse.move(0, 0);
  const primary = await colourOf(page, 'bg-primary', 'backgroundColor');
  return page.locator('main').locator('button, a').evaluateAll(
    (els, colour) => els.filter((el) => getComputedStyle(el).backgroundColor === colour).map((el) => (el.textContent ?? '').trim()),
    primary,
  );
}

// К10: "горе вляво върху сивия фон е само логото (хапче с „Invoicely“), без меню и аватар".
async function onlyTheLogoOnTop(page: Page): Promise<void> {
  const banner = page.getByRole('banner');
  await expect(banner).toHaveText(T.product);
  await expect(banner.locator('button, a, input, [aria-haspopup]')).toHaveCount(0); // no menu, no avatar
  await expect(avatarMenu(page)).toHaveCount(0);
  const logo = banner.getByText(T.product, { exact: true });
  const b = await box(logo);
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  expect(b.x + b.width / 2).toBeLessThan(viewport.width / 3); // on the left
  expect(b.y).toBeLessThan(80); // on top
  const look = await logo.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, page: getComputedStyle(document.body).backgroundColor, radius: parseFloat(s.borderTopLeftRadius), height: el.getBoundingClientRect().height };
  });
  expect(look.bg).toBe(await colourOf(page, 'bg-card', 'backgroundColor')); // a white pill
  expect(look.page).toBe(await colourOf(page, 'bg-canvas', 'backgroundColor')); // on the grey canvas
  expect(look.radius).toBeGreaterThanOrEqual(look.height / 2); // a pill
}

// К10: one white card in the middle; one orange button of the full width; the link under it, in the middle of the card.
async function oneCardInTheMiddle(page: Page, title: string, fields: readonly string[], submit: string, link: string): Promise<void> {
  const cards = page.locator('main [data-slot="card"]');
  await expect(cards).toHaveCount(1);
  const card = cards.first();
  await expect(card.getByRole('heading', { level: 1 })).toHaveText(title);
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  const c = await box(card);
  expect(Math.abs(c.x + c.width / 2 - viewport.width / 2)).toBeLessThan(2); // in the middle
  expect(await card.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(await colourOf(page, 'bg-card', 'backgroundColor')); // white
  let above = -Infinity;
  for (const label of fields) {
    const f = await box(card.getByLabel(label, { exact: true }));
    expect(f.y).toBeGreaterThan(above); // the fields in this order, one under the other
    above = f.y;
  }
  const button = card.getByRole('button', { name: submit, exact: true });
  expect(await orangeInMain(page)).toEqual([submit]); // one orange button
  const b = await box(button);
  const f = await box(card.getByLabel(fields[0] ?? '', { exact: true }));
  expect(Math.abs(b.width - f.width)).toBeLessThan(1); // "на цялата ширина": as wide as the fields
  expect(b.y).toBeGreaterThan(above); // under the fields
  const l = await box(card.getByRole('link', { name: link, exact: true }));
  expect(l.y).toBeGreaterThanOrEqual(b.y + b.height); // under the button
  expect(Math.abs(l.x + l.width / 2 - (c.x + c.width / 2))).toBeLessThan(2); // in the middle of the card
}

// К9: Tab from the top of the page; every stop shows the focus. Returns the labels of the stops in order.
async function tabThrough(page: Page, stops: number, problems: string[], where: string): Promise<string[]> {
  const seen: string[] = [];
  for (let i = 0; i < stops; i += 1) {
    await page.keyboard.press('Tab');
    const r = await focusIsVisible(page);
    if (!r.ok) problems.push(`${where}: no visible focus on ${r.what}`);
    seen.push(await focusedLabel(page));
  }
  return seen;
}

test('К1: the login links to "Създай профил", which opens the screen with the title and the button "Създай профил"; "Регистрация" and "Регистрирай се" are nowhere', async ({ page }) => {
  await page.goto(web('/login'));
  const link = page.getByRole('link', { name: T.createProfile, exact: true });
  await expect(link).toBeVisible();
  await expect(page.getByText(T.oldLink, { exact: true })).toHaveCount(0);
  await link.click();
  await expect(page).toHaveURL((u) => u.pathname === '/register');
  await expect(page.getByRole('heading', { level: 1, name: T.createProfile, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: T.createProfile, exact: true })).toBeVisible();
  await expect(page.getByText(T.oldLink, { exact: true })).toHaveCount(0);
  await expect(page.getByText(T.oldSubmit, { exact: true })).toHaveCount(0);
});

test('К2, К3: a new person creates a profile (7 characters: "Поне 8 знака", nothing sent), confirms the email, logs in and sees "Добави първата си фирма" with "ЕИК", "Намери", "Към таблото" and "Кантора: Мария Тестова"', async ({ page, mail }) => {
  const email = uniqueEmail('maria', 'kantora-test.test');
  const password = newPassword();
  let signups = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/auth/v1/signup')) signups += 1;
  });

  await page.goto(web('/login'));
  await openRegistration(page);
  await register(page, MARIA_NAME, email, 'Lipa-26'); // 7 characters
  await expect(registrationForm(page).password).toHaveAccessibleDescription(new RegExp(R.min8)); // К2: under the field
  await page.waitForTimeout(500);
  expect(signups).toBe(0); // К2: "нищо не се праща"

  await registrationForm(page).password.fill(password);
  await registrationForm(page).submit.click();
  await expect(page.getByText(R.sent(email), { exact: true })).toBeVisible(); // К2
  expect(signups).toBe(1);

  await page.goto(await mail.confirmationLink(email)).catch(() => undefined); // К3: "Когато потвърдя имейла"
  await page.goto(web('/'));
  if ((await loggedIn(page).count()) === 0) await logIn(page, { email, password });
  await expect(firstScreen(page)).toBeVisible(); // К3
  await expect(page.getByRole('textbox', { name: C.eik, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: C.find, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: T.toDashboard, exact: true })).toBeVisible();
  await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21 (in the menu of the avatar); К3: "Горе пише „Кантора: Мария Тестова“"
  await expect(page.getByText(R.noCompanies, { exact: true })).toHaveCount(0); // "вместо празното табло"
  await expect(page).toHaveURL((u) => u.pathname === '/');
});

test('К4: on the first screen "Намери" with the ЕИК of Фирма Г leads to the step "Данни" of INV-210, and after "Запиши" the company is added', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await logInto(page, maria);
  await expect(firstScreen(page)).toBeVisible();
  await findEik(page, EIK.firmaG);
  await expect(page.getByText(C.found, { exact: true })).toBeVisible(); // the step "Данни" (INV-210 К3)
  await saveButton(page).click();
  await expect(page.getByText(C.added('Фирма Г ЕООД'), { exact: true })).toBeVisible(); // INV-210 К6
  await expect(page).toHaveURL(CARD_URL); // INV-210 К7
  expect((await companiesOf(maria.workspaceId)).map((r) => r.name)).toEqual(['Фирма Г ЕООД']); // "фирмата е добавена"
});

test('К5: "Към таблото" shows the dashboard with "Още нямаш фирми" and "Добави фирма"; "/" opened again in the session is the dashboard; after "Изход" and a new login the first screen is back', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await logInto(page, maria);
  await toDashboard(page);
  await expect(page.getByText(C.noCompanies, { exact: true })).toBeVisible(); // К5
  await expect(page.getByRole('link', { name: C.addCompany, exact: true })).toBeVisible(); // К5
  await expect(page).toHaveURL((u) => u.pathname === '/');

  await page.goto(web('/')); // "Когато после отворя / пак в същата сесия"
  await expect(page.getByRole('heading', { level: 1, name: T.dashboardTitle, exact: true })).toBeVisible();
  await expect(page.getByText(C.noCompanies, { exact: true })).toBeVisible();
  await expect(firstScreen(page)).toHaveCount(0); // "виждам таблото, не първия екран"

  // Agent notes: "в същата сесия" is until "Изход"; the next login into a workspace without companies shows it again.
  await logOut(page);
  await logIn(page, maria);
  await expect(firstScreen(page)).toBeVisible();
});

test('К6: a workspace with a company opens on the dashboard, as before; "Добави първата си фирма" is not there', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await createCompany(await accessToken(maria.email, maria.password), maria.workspaceId, FIRMA_A);
  await logInto(page, maria);
  await expect(page.getByRole('heading', { level: 1, name: T.dashboardTitle, exact: true })).toBeVisible();
  await expect(page.getByText(FIRMA_A.name).first()).toBeVisible();
  await expect(firstScreen(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: T.toDashboard, exact: true })).toHaveCount(0);
});

test('К7: the menu of the avatar shows my name "Мария Тестова", under it my email, and "Изход"', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await logInto(page, maria);
  await avatarMenu(page).first().click();
  const menu = page.getByRole('menu');
  const name = menu.getByText(MARIA_NAME, { exact: true });
  const email = menu.getByText(maria.email, { exact: true });
  const logout = menu.getByRole('menuitem', { name: T.logout, exact: true });
  await expect(name).toBeVisible();
  await expect(email).toBeVisible();
  await expect(logout).toBeVisible();
  const n = await box(name);
  const e = await box(email);
  expect(e.y).toBeGreaterThanOrEqual(n.y + n.height - 1); // the email under the name
  expect((await box(logout)).y).toBeGreaterThan(e.y); // "Изход" under them
});

test('К9: the login, the registration and the first screen with the keyboard only: the focus is visible everywhere and axe finds nothing "serious" or "critical"', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  const problems: string[] = [];

  // Each screen is opened anew, so Tab starts at the top of the page.
  await page.goto(web('/login'));
  await expect(loginForm(page).login).toBeVisible();
  expect(await seriousOrCritical(page)).toEqual([]); // the login
  expect(await tabThrough(page, 4, problems, 'the login')).toEqual(['Имейл', 'Парола', T.login, T.createProfile]);
  await page.keyboard.press('Enter'); // "Създай профил" with the keyboard
  await expect(page.getByRole('heading', { level: 1, name: T.createProfile, exact: true })).toBeVisible();

  await page.goto(web('/register'));
  await expect(registrationForm(page).submit).toBeVisible();
  expect(await seriousOrCritical(page)).toEqual([]); // the registration
  expect(await tabThrough(page, 5, problems, 'the registration')).toEqual(['Име', 'Имейл', 'Парола', T.createProfile, T.toLogin]);
  await page.keyboard.press('Enter'); // back to the login with the keyboard
  await expect(page.getByRole('heading', { level: 1, name: T.login, exact: true })).toBeVisible();

  // The login with the keyboard only: Tab to "Имейл", type, Tab, type, Enter.
  await page.goto(web('/login'));
  await expect(loginForm(page).login).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.type(maria.email);
  await page.keyboard.press('Tab');
  await page.keyboard.type(maria.password);
  await page.keyboard.press('Enter');
  await expect(firstScreen(page)).toBeVisible();
  const eik = page.getByRole('textbox', { name: C.eik, exact: true });
  await expect(eik).toBeFocused(); // the only field of the step "ЕИК" has the focus (INV-210 К11)
  const field = await focusIsVisible(page);
  if (!field.ok) problems.push(`the first screen: no visible focus on ${field.what}`);
  expect(await seriousOrCritical(page)).toEqual([]); // the first screen
  await page.keyboard.press('Tab');
  expect(await focusedLabel(page)).toBe(C.find);
  const find = await focusIsVisible(page);
  if (!find.ok) problems.push(`the first screen: no visible focus on ${find.what}`);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab'); // before the form: "Към таблото" with the title
  expect(await focusedLabel(page)).toBe(T.toDashboard);
  const link = await focusIsVisible(page);
  if (!link.ok) problems.push(`the first screen: no visible focus on ${link.what}`);
  expect(problems).toEqual([]); // К9: "фокусът се вижда навсякъде"
  await page.keyboard.press('Enter'); // "Към таблото" with the keyboard
  await expect(page.getByText(C.noCompanies, { exact: true })).toBeVisible();
});

test('К9: at 375 px the login, the registration and the first screen do not scroll sideways', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(web('/login'));
  await expect(loginForm(page).login).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);
  await page.getByRole('link', { name: T.createProfile, exact: true }).click();
  await expect(registrationForm(page).submit).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);
  await page.getByRole('link', { name: T.toLogin, exact: true }).click();
  await logIn(page, maria);
  await expect(firstScreen(page)).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);
});

test('К10: the login is the logo alone on the grey canvas top left, and in the middle a white card with "Вход", "Имейл", "Парола", one orange "Вход" of the full width and under it "Създай профил"', async ({ page }) => {
  await page.goto(web('/login'));
  await expect(loginForm(page).login).toBeVisible();
  await onlyTheLogoOnTop(page);
  await oneCardInTheMiddle(page, T.login, ['Имейл', 'Парола'], T.login, T.createProfile);
});

test('К10: "Създай профил" is the same: the logo alone on top, the white card with "Създай профил", "Име", "Имейл", "Парола", one orange "Създай профил" and under it "Имам акаунт: към входа"', async ({ page }) => {
  await page.goto(web('/register'));
  await expect(registrationForm(page).submit).toBeVisible();
  await onlyTheLogoOnTop(page);
  await oneCardInTheMiddle(page, T.createProfile, ['Име', 'Имейл', 'Парола'], T.createProfile, T.toLogin);
});

test('К11: "Добави първата си фирма" is a page in the frame after the login: the title, under it the muted line, "Към таблото" on the right of the title, and "Намери" is the only orange button', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await logInto(page, maria);
  const title = firstScreen(page);
  await expect(title).toBeVisible();
  await expect(avatarMenu(page)).toBeVisible(); // the frame after the login: the top bar with the avatar
  await expectWorkspaceInAvatarMenu(page, MARIA_NAME); // INV-109 К21: in the menu of the avatar
  await expect(page.getByRole('dialog')).toHaveCount(0); // a page, not a dialog

  const t = await box(title);
  const lead = page.getByText(T.lead, { exact: true });
  const l = await box(lead);
  expect(l.y).toBeGreaterThanOrEqual(t.y + t.height - 1); // under the title
  expect(await lead.evaluate((el) => getComputedStyle(el).color)).toBe(await colourOf(page, 'text-muted-foreground', 'color')); // muted

  const link = page.getByRole('link', { name: T.toDashboard, exact: true });
  const k = await box(link);
  expect(k.x).toBeGreaterThanOrEqual(t.x + t.width); // on the right of the title
  expect(k.y + k.height).toBeGreaterThan(t.y); // on the same band as the title and its line, above the form
  expect(k.y).toBeLessThan(l.y + l.height);
  expect(k.y).toBeLessThan((await box(page.getByRole('textbox', { name: C.eik, exact: true }))).y);

  expect(await orangeInMain(page)).toEqual([C.find]); // "Единственият оранжев бутон е „Намери“"
});
