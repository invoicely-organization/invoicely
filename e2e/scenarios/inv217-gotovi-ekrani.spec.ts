// INV-217 "Готовите екрани по прототипа": the criteria that need a real browser and the real stack. The start of each
// ready screen (PageHeader: the link back, the title, the muted line) with one orange action (К1, К2, К4, К5, К6, К7), the
// answer without an access (К3), the logo before the login against the one after it (К8), one h1 and 375 px (К9), the
// keyboard, the visible focus and axe (К10). The same in jsdom is in apps/web/src/app/ready-screens.test.tsx and
// apps/web/src/screens/guest-layout/guest-layout.test.tsx; К11 is the scenarios S-05 step 4 and S-17 step 4 (the name
// of the company in the line under the title) and S-02 and S-03 (the toasts).
import type { Locator, Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { focusedLabel, focusIsVisible, scrollsSideways, seriousOrCritical } from '../support/a11y';
import { isLocal, web } from '../support/env';
import type { LoginCredentials } from '../support/kantora';
import { accessToken } from '../support/registration';
import { box, C, createCompany, EIK, findEik, FIRMA_A, openAddCompany } from '../support/companies';
import { toast } from '../support/transfers';

test.skip(!isLocal, 'local stack only');

// Texts of the task, exactly as written there.
const T = {
  back: 'Табло', // the table: „Връзка назад“
  cardTitle: 'Данни на фирмата', // К1
  cardLine: 'Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026', // К1
  save: 'Запиши', // К2, К4
  addAccount: 'Добави сметка', // К2
  savedCard: 'Промените са записани.', // К2
  noAccess: 'Нямаш достъп до тази фирма', // К3
  toDashboard: 'Към таблото', // К3, К7
  workspaceTitle: 'Кантора', // К4
  workspaceLine: 'Мария Тестова', // К4
  team: 'Екип', // К4
  savedWorkspace: 'Записано', // К4
  numberingTitle: 'Номерация', // К5
  numberingLine: 'Фирма А ЕООД', // К5
  numberingExplanation:
    'Ако фирмата е издавала документи в друг софтуер, въведи следващия номер след последния издаден там. Началният номер се задава веднъж.', // К5: „както досега“ (INV-161)
  addCompanyTitle: 'Добави фирма', // К6 (INV-210 К12)
  addCompanyLead: 'Въведи ЕИК. Името и адресът идват от VIES.', // К6
  firstTitle: 'Добави първата си фирма', // К6 (INV-211 К11)
  notFoundTitle: 'Няма такава страница', // К7
  notFoundLine: 'Адресът не съществува или е преместен.', // К7
  toCompanies: 'Към фирмите', // К7
  product: 'Invoicely', // К8
  login: 'Вход', // К8
  createProfile: 'Създай профил', // К8
};

// The workspace of the table (К4: „Мария Тестова“) and Фирма А ЕООД of К1: ЕИК 175074752, „Води се от 01.12.2026“.
const MARIA = { name: 'Мария Тестова', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-test.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };
const FIRMA_A_OF_THE_TABLE = { ...FIRMA_A, eik: '175074752', vatNumber: 'BG175074752', startDate: '2026-12-01' };

type KantoraFixture = (o: typeof MARIA) => Promise<LoginCredentials & { workspaceId: string }>;

async function mariaWithFirmaA(kantora: KantoraFixture): Promise<LoginCredentials & { companyId: string }> {
  const m = await kantora(MARIA);
  const companyId = await createCompany(await accessToken(m.email, m.password), m.workspaceId, FIRMA_A_OF_THE_TABLE);
  return { ...m, companyId };
}

async function logInto(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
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
// off the page first: a button under it shows its hover colour.
async function orangeInMain(page: Page): Promise<string[]> {
  await page.mouse.move(0, 0);
  const primary = await colourOf(page, 'bg-primary', 'backgroundColor');
  return page.locator('main').locator('button, a').evaluateAll(
    (els, colour) => els.filter((el) => getComputedStyle(el).backgroundColor === colour).map((el) => (el.textContent ?? '').trim()),
    primary,
  );
}

const main = (page: Page) => page.getByRole('main');
const title = (page: Page, name: string) => main(page).getByRole('heading', { level: 1, name, exact: true });
const backLink = (page: Page) => main(page).getByRole('link', { name: T.back, exact: true });

// К1, К4, К5, К6, К7, К9: the start of the screen: the link back to "/" (when the screen has one) above the one h1, and
// the muted line under it.
async function expectHeader(page: Page, name: string, line: string, back: boolean): Promise<void> {
  const h1 = title(page, name);
  await expect(h1).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1); // К9: "точно едно заглавие от първо ниво"
  const exactly = new RegExp(`^${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  const muted = main(page).locator('p').filter({ hasText: exactly });
  await expect(muted).toBeVisible();
  const t = await boxOf(h1);
  expect((await boxOf(muted)).y).toBeGreaterThanOrEqual(t.y + t.height - 1); // under the title
  expect(await muted.evaluate((el) => getComputedStyle(el).color)).toBe(await colourOf(page, 'text-muted-foreground', 'color')); // muted
  if (back) {
    await expect(backLink(page)).toHaveAttribute('href', '/');
    const b = await boxOf(backLink(page));
    expect(b.y + b.height).toBeLessThanOrEqual(t.y + 1); // above the title
    expect(await backLink(page).evaluate((el) => getComputedStyle(el).color)).toBe(await colourOf(page, 'text-muted-foreground', 'color')); // the muted link of the prototype
  } else {
    await expect(backLink(page)).toHaveCount(0);
  }
}

// К10: axe finds nothing "serious" or "critical". The pointer is moved off the page first: a button under it (where the
// last click was) shows its hover colour, which is not the look of the screen.
async function axe(page: Page): Promise<string[]> {
  await page.mouse.move(0, 0);
  return seriousOrCritical(page);
}

// К10: from the last stop of the top bar, Tab goes to the link back, before the content of the screen, and its focus is
// seen; axe finds nothing "serious" or "critical".
async function expectKeyboardAndAxe(page: Page, back: boolean): Promise<void> {
  if (back) {
    await page.getByRole('banner').evaluate((bar) => {
      const stops = [...bar.querySelectorAll<HTMLElement>('a[href], button, input, [tabindex]:not([tabindex="-1"])')];
      stops.at(-1)?.focus();
    });
    await page.keyboard.press('Tab');
    expect(await focusedLabel(page)).toBe(T.back); // К10: "връзката назад се стига с Tab преди съдържанието"
    await expect(backLink(page)).toBeFocused();
    const seen = await focusIsVisible(page);
    expect(seen.ok, `no visible focus on ${seen.what}`).toBe(true); // К10: "фокусът се вижда"
  }
  expect(await axe(page)).toEqual([]); // К10: axe
}

// К9: at 375 px the page does not scroll sideways, and what stands next to the title goes under it.
async function expectNarrow(page: Page, name: string): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(title(page, name)).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false); // К9
}

test('К1, К9, К10: „Данни на фирмата“ of Фирма А ЕООД: "Табло", the title, under it "Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026"; Tab reaches "Табло" first; axe; 375 px', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await logInto(page, m);
  await page.goto(web(`/c/${m.companyId}`));
  await expectHeader(page, T.cardTitle, T.cardLine, true); // К1
  await expect(main(page).getByRole('heading', { name: FIRMA_A.name, exact: true })).toHaveCount(0); // К1: the name is not the title
  await expect(main(page).getByRole('button', { name: T.addAccount, exact: true })).toBeVisible();
  await expectKeyboardAndAxe(page, true); // К10
  await expectNarrow(page, T.cardTitle); // К9
  await backLink(page).click();
  await expect(page).toHaveURL(web('/')); // "Табло" leads to the dashboard
});

test('К2: on „Данни на фирмата“ the only orange button is "Запиши"; "Добави сметка" is white with an outline; a saved phone shows the toast "Промените са записани." and the screen stays', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await logInto(page, m);
  await page.goto(web(`/c/${m.companyId}`));
  const add = main(page).getByRole('button', { name: T.addAccount, exact: true });
  await expect(add).toBeVisible();
  expect(await orangeInMain(page)).toEqual([T.save]); // К2
  const look = await add.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, ring: getComputedStyle(el).boxShadow }));
  expect(look.bg).toBe(await colourOf(page, 'bg-background', 'backgroundColor')); // white
  expect(look.ring).not.toBe('none'); // with an outline (the inset ring of `outline`)

  await box(page, C.phone).fill('+359 2 000 0001');
  await main(page).getByRole('button', { name: T.save, exact: true }).click();
  const saved = toast(page, T.savedCard);
  await expect(saved).toBeVisible(); // К2: "долу излиза тост"
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  expect((await boxOf(saved)).y).toBeGreaterThan(viewport.height / 2); // at the bottom
  await expect(page).toHaveURL(web(`/c/${m.companyId}`)); // К2: "оставам на екрана"
  await expect(title(page, T.cardTitle)).toBeVisible();
});

test('К3: without an access the card shows "Нямаш достъп до тази фирма" and "Към таблото", nothing of the company; "Към таблото" opens /', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const ivan = await kantora(IVAN);
  await logInto(page, ivan);
  await page.goto(web(`/c/${m.companyId}`));
  await expect(main(page).getByText(T.noAccess, { exact: true })).toBeVisible(); // К3
  await expect(main(page).getByText(/Фирма А ЕООД|175074752|Води се от/)).toHaveCount(0); // "без заглавната част с данни на фирмата"
  await expect(title(page, T.cardTitle)).toHaveCount(0);
  expect(await axe(page)).toEqual([]);
  await main(page).getByRole('link', { name: T.toDashboard, exact: true }).click(); // К3
  await expect(page).toHaveURL(web('/'));
});

test('К4, К9, К10: „Кантора“: "Табло", the title, under it "Мария Тестова"; the only orange button is "Запиши", "Екип" has an outline; the toast after the save is "Записано"', async ({ page, kantora }) => {
  const m = await kantora(MARIA);
  await logInto(page, m);
  await page.goto(web('/workspace'));
  await expectHeader(page, T.workspaceTitle, T.workspaceLine, true); // К4
  expect(await orangeInMain(page)).toEqual([T.save]); // К4
  const team = main(page).getByRole('link', { name: T.team, exact: true });
  expect(await team.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(await colourOf(page, 'bg-background', 'backgroundColor'));
  await expectKeyboardAndAxe(page, true); // К10
  await page.getByRole('textbox', { name: 'Име на кантората', exact: true }).fill('Счетоводна кантора Тест');
  await main(page).getByRole('button', { name: T.save, exact: true }).click();
  await expect(toast(page, T.savedWorkspace)).toBeVisible(); // К4: "тостът е „Записано“"
  await expect(page).toHaveURL(web('/workspace'));
  await expectNarrow(page, T.workspaceTitle); // К9
});

test('К5, К9, К10: „Номерация“ of Фирма А ЕООД: "Табло", the title "Номерация" and under it "Фирма А ЕООД"; the explanation as before', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await logInto(page, m);
  await page.goto(web(`/c/${m.companyId}/numbering`));
  await expectHeader(page, T.numberingTitle, T.numberingLine, true); // К5
  // К5: the explanation as before, under the start of the screen. The rows of the sequences are tested in jsdom
  // (apps/web/src/app/ready-screens.test.tsx): the api of the sequences (INV-160) is not in the stack yet.
  const explanation = main(page).getByText(T.numberingExplanation, { exact: true });
  await expect(explanation).toBeVisible();
  const t = await boxOf(title(page, T.numberingTitle));
  expect((await boxOf(explanation)).y).toBeGreaterThan(t.y + t.height);
  await expectKeyboardAndAxe(page, true); // К10
  await expectNarrow(page, T.numberingTitle); // К9
});

test('К6, К9, К10: „Добави фирма“: "Табло", the title, the muted line; what VIES gave is a column of pairs with a muted label in a column of one width', async ({ page, kantora }) => {
  const m = await kantora(MARIA);
  await logInto(page, m);
  await openAddCompany(page);
  await expectHeader(page, T.addCompanyTitle, T.addCompanyLead, true); // К6 (INV-210 К12)
  await expectKeyboardAndAxe(page, true); // К10
  await findEik(page, EIK.firmaG);
  await expect(page.getByText(C.found, { exact: true })).toBeVisible();
  const labels = main(page).locator('dt');
  await expect(labels).toHaveText(['Фирма', 'Адрес', 'ДДС']); // К6
  const muted = await colourOf(page, 'text-muted-foreground', 'color');
  const boxes = [];
  for (const label of await labels.all()) {
    expect(await label.evaluate((el) => getComputedStyle(el).color)).toBe(muted); // a muted label
    boxes.push(await boxOf(label));
  }
  const values = await Promise.all((await main(page).locator('dd').all()).map((v) => boxOf(v)));
  for (const b of boxes) expect(Math.abs(b.width - (boxes[0]?.width ?? 0))).toBeLessThan(1); // К6: "в колона с еднаква ширина"
  for (const v of values) expect(Math.abs(v.x - (values[0]?.x ?? 0))).toBeLessThan(1); // the values in one column next to them
  expect(values[0]?.x ?? 0).toBeGreaterThan((boxes[0]?.x ?? 0) + (boxes[0]?.width ?? 0) - 1);
  expect(await axe(page)).toEqual([]); // К10: the step "Данни"
  await expectNarrow(page, T.addCompanyTitle); // К9
});

test('К6, К9: „Добави първата си фирма“: the title and the line of INV-211 К11 without a link back; at 375 px "Към таблото" goes under the title', async ({ page, kantora }) => {
  const m = await kantora(MARIA);
  await logInto(page, m);
  await expectHeader(page, T.firstTitle, T.addCompanyLead, false); // К6
  expect(await axe(page)).toEqual([]); // К10
  await expectNarrow(page, T.firstTitle); // К9
  const t = await boxOf(title(page, T.firstTitle));
  const link = await boxOf(main(page).getByRole('link', { name: T.toDashboard, exact: true }));
  expect(link.y).toBeGreaterThanOrEqual(t.y + t.height - 1); // К9: "действията минават под заглавието"
});

test('К7, К9, К10: /nyama after the login: "Няма такава страница", under it "Адресът не съществува или е преместен." and one orange "Към таблото" to /; no "Към фирмите"', async ({ page, kantora }) => {
  const m = await kantora(MARIA);
  await logInto(page, m);
  await page.goto(web('/nyama'));
  await expectHeader(page, T.notFoundTitle, T.notFoundLine, false); // К7
  expect(await orangeInMain(page)).toEqual([T.toDashboard]); // К7: one orange button
  await expect(page.getByText(T.toCompanies)).toHaveCount(0); // К7
  await expectKeyboardAndAxe(page, false); // К10
  await expectNarrow(page, T.notFoundTitle); // К9
  await main(page).getByRole('link', { name: T.toDashboard, exact: true }).click();
  await expect(page).toHaveURL(web('/')); // К7
});

test('К8, К9, К10: „Вход“ and „Създай профил“ show the logo of the frame after the login (the pill with the two squares and „Invoicely“), not a link', async ({ page, kantora }) => {
  const m = await kantora(MARIA);
  const logoLook = (logo: Locator) =>
    logo.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, height: el.getBoundingClientRect().height, radius: s.borderTopLeftRadius, font: `${s.fontFamily} ${s.fontSize} ${s.fontWeight}` };
    });
  const guestLogo = page.getByRole('banner').locator('[data-slot="logo"]');

  await page.goto(web('/login'));
  await expect(page.getByRole('heading', { level: 1, name: T.login, exact: true })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1); // К9
  await expect(guestLogo).toHaveText(T.product); // К8
  await expect(page.getByRole('banner').locator('a, button')).toHaveCount(0); // К8: "не е връзка"
  await expect(guestLogo.locator('[aria-hidden="true"] > *')).toHaveCount(2); // К8: the two squares
  const before = await logoLook(guestLogo);
  expect(await axe(page)).toEqual([]); // К10
  expect(await scrollsSideways(page)).toBe(false);

  await page.getByRole('link', { name: T.createProfile, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: T.createProfile, exact: true })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1); // К9
  await expect(guestLogo).toHaveText(T.product); // К8
  await expect(page.getByRole('banner').locator('a, button')).toHaveCount(0);
  expect(await logoLook(guestLogo)).toEqual(before); // the same logo on both
  expect(await axe(page)).toEqual([]); // К10

  // К8: "същото хапче ... като след вход": the white pill of the same height, radius and type as after the login.
  await page.goto(web('/login'));
  await logIn(page, m);
  await expect(loggedIn(page)).toBeVisible();
  const after = page.getByRole('banner').getByText(T.product, { exact: true });
  await expect(after).toBeVisible();
  const look = await logoLook(after);
  expect({ bg: look.bg, height: look.height, radius: look.radius, font: look.font }).toEqual(before);
});
