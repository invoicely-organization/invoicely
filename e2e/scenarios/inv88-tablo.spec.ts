// INV-88 "Таблото „Всички фирми“ и блокът „Днес“": the criteria against the local stack (the api with the background
// jobs on, the database, the web in Chromium). "В тестовете днес е 30.11.2026, освен ако критерият казва друго": the
// stack's clock; the tests that move it are tagged @clock and run alone, after the others. К16 is S-13
// (s13-tablo.spec.ts), S-14 (s14-tablo-staging.spec.ts) and S-05 step 4 (s05-namiram-firma.spec.ts). The contract and
// the screen these tests assume are at the top of e2e/support/dashboard.ts.
import { expect, logIn, test } from '../support/test';
import type { Locator, Page } from '@playwright/test';
import { isLocal, web } from '../support/env';
import { freshKantora, type Kantora } from '../support/kantora';
import { accessToken } from '../support/registration';
import { C, EIK, toDashboard } from '../support/companies';
import { DEFAULT_NOW, sofia } from '../support/clock';
import { getJob, postRefresh, short, waitDeadlines } from '../support/deadlines';
import { scrollsSideways, seriousOrCritical } from '../support/a11y';
import { colourOf, orangeIn } from '../support/transfers';
import { personWithoutWorkspace, tokenFor } from '../support/team';
import {
  addCompany,
  addCompanyLink,
  allCompanies,
  allFirms,
  B,
  companyOf,
  dashboard,
  type Dashboard,
  firmNames,
  firmRow,
  firmRowCount,
  getDashboard,
  main,
  memberOf,
  openFindingWithTask,
  rowsIn,
  rowWith,
  searchField,
  seedFast,
  seedTablo,
  seeAll,
  setState,
  stateOf,
  surfaceOf,
  type Tablo,
  TABLO,
  testEik,
  tile,
  todayRegion,
  upcomingOf,
  waitDashboard,
  weekRegion,
} from '../support/dashboard';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

// The seed „Кантора Табло“ of the doc, made once per worker: the tests that use it only read (and click on the screen).
let tabloSeed: Promise<Tablo> | undefined;
function tablo(): Promise<Tablo> {
  tabloSeed ??= seedTablo((o) => freshKantora(o));
  return tabloSeed;
}

// Logs in on "/" and waits for the dashboard.
async function open(page: Page, who: Kantora | { email: string; password: string }): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(main(page).getByRole('heading', { level: 1, name: B.title, exact: true })).toBeVisible();
}

const names = (cs: readonly { companyName: string }[]) => cs.map((c) => c.companyName);

// The look of an element: its background colour and image, the colour of its text and its box shadow.
async function lookOf(locator: Locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, image: cs.backgroundImage, color: cs.color, shadow: cs.boxShadow, decoration: cs.textDecorationLine };
  });
}

// "Кантора Табло" ---------------------------------------------------------------------------------------------------

test('К1, К2, К3, К4: the counts are „Спешно 1“, „Има работа 1“, „Наред 1“; Фирма Червена is red with „ДДС за 09.2026, изтекъл преди 47 дни“, Фирма Жълта (missing data) yellow, Фирма Зелена green with „ДДС за 11.2026, срок след 14 дни“; the filter by „Спешно“ leaves only the red one', async () => {
  test.setTimeout(120_000);
  const s = await tablo();
  const d = await dashboard(s.token, s.maria.workspaceId);
  expect(d.counts).toEqual({ red: 1, yellow: 1, green: 1, total: 3 }); // К1
  expect(companyOf(d, TABLO.red)).toMatchObject({
    state: 'red',
    nextAction: { kind: 'vat_return', period: '2026-09', dueDate: '2026-10-14', daysLeft: -47, blockingFindings: 0, criticalFindings: 0 },
  }); // К2 "ДДС за 09.2026, изтекъл преди 47 дни"
  expect(companyOf(d, TABLO.yellow)?.state).toBe('yellow'); // К3
  expect(companyOf(d, TABLO.yellow)?.nextAction?.warningFindings).toBe(1); // К3: the warning „Липсват данни за фактура“
  expect(companyOf(d, TABLO.green)).toMatchObject({
    state: 'green',
    nextAction: { kind: 'vat_return', period: '2026-11', dueDate: '2026-12-14', daysLeft: 14, warningFindings: 0 },
  }); // К4 "ДДС за 11.2026, срок след 14 дни"

  const red = await dashboard(s.token, s.maria.workspaceId, { state: 'red' });
  expect(names(red.companies.items)).toEqual([TABLO.red]); // К1 "оставя в списъка само червената"
  expect(red.counts).toEqual(d.counts); // the tiles count all the companies, whatever the filter
});

test('К1, К21, К24: three equal tiles in one row „Спешно 1“, „Има работа 1“, „Наред 1“ with their lines; „Спешно“ over 0 is the orange tile with white text; a click filters, the same tile again removes the filter; the chosen tile has a black outline', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await tablo();
  await open(page, s.maria);
  await expect(tile(page, B.red, 1)).toBeVisible(); // К1
  await expect(tile(page, B.yellow, 1)).toBeVisible();
  await expect(tile(page, B.green, 1)).toBeVisible();
  await expect(tile(page, B.red)).toContainText(B.redLine); // К24
  await expect(tile(page, B.yellow)).toContainText(B.yellowLine);
  await expect(tile(page, B.green)).toContainText(B.greenLine(3)); // К24 "(общият брой фирми)"

  // К24 "три еднакви плочки в един ред, в реда „Спешно“, „Има работа“, „Наред“"
  const boxes = await Promise.all([B.red, B.yellow, B.green].map((l) => tile(page, l).boundingBox()));
  const [r, y, g] = boxes;
  if (!r || !y || !g) throw new Error('a tile has no box');
  for (const b of [y, g]) {
    expect(Math.abs(b.y - r.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.width - r.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.height - r.height)).toBeLessThanOrEqual(1);
  }
  expect(r.x).toBeLessThan(y.x);
  expect(y.x).toBeLessThan(g.x);

  // К24 "Когато „Спешно“ е над 0, тогава тя е оранжевата плочка с бял текст"; the other two are white.
  await page.mouse.move(0, 0);
  const card = await colourOf(page, 'bg-card', 'backgroundColor');
  const hot = await lookOf(tile(page, B.red));
  expect(hot.image).toContain('gradient');
  expect(hot.color).toBe('rgb(255, 255, 255)');
  for (const l of [B.yellow, B.green]) {
    const look = await lookOf(tile(page, l));
    expect([look.bg, look.image], l).toEqual([card, 'none']);
  }

  // К1, К21
  await tile(page, B.red).click();
  await expect(tile(page, B.red)).toHaveAttribute('aria-pressed', 'true');
  await expect(firmRow(page, TABLO.red)).toBeVisible(); // К1
  await expect(firmRow(page, TABLO.yellow)).toHaveCount(0);
  await expect(firmRow(page, TABLO.green)).toHaveCount(0);
  await tile(page, B.red).click(); // К21 "същия брояч втори път"
  await expect(tile(page, B.red)).toHaveAttribute('aria-pressed', 'false');
  for (const n of [TABLO.red, TABLO.yellow, TABLO.green]) await expect(firmRow(page, n)).toBeVisible(); // К21

  // К24 "Плочката, по която е филтрирано, е с черен контур" (a white tile; the outline of the theme's foreground).
  const foreground = await colourOf(page, 'text-foreground', 'color');
  await tile(page, B.yellow).click();
  await expect(tile(page, B.yellow)).toHaveAttribute('aria-pressed', 'true');
  await expect(firmRow(page, TABLO.yellow)).toBeVisible();
  await expect(firmRow(page, TABLO.red)).toHaveCount(0);
  await page.mouse.move(0, 0);
  const pressed = await lookOf(tile(page, B.yellow));
  expect(pressed.shadow).toContain(foreground);
  expect(pressed.shadow).toContain('2px');
  await tile(page, B.yellow).click();
  await expect(tile(page, B.yellow)).toHaveAttribute('aria-pressed', 'false');
});

test('К18, К23, К26: „Табло“ with „Всички фирми“ under it and, on the right, „Търси фирма или ЕИК“ and „Добави фирма“, the one orange button; „Отвори“ is dark and „Виж всички (2)“ a link; the list is a table in a white card with „Фирма“, „Какво остава“, „ЕИК …“ and „Отвори“ to „Задачи“, as a click on the row', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await tablo();
  await open(page, s.maria);

  // К18
  const h1 = main(page).getByRole('heading', { level: 1, name: B.title, exact: true });
  const subtitle = main(page).getByText(B.subtitle, { exact: true });
  await expect(subtitle).toBeVisible();
  await expect(searchField(page)).toBeVisible();
  await expect(addCompanyLink(page)).toBeVisible();
  const [hb, sb, fb, ab] = await Promise.all([h1.boundingBox(), subtitle.boundingBox(), searchField(page).boundingBox(), addCompanyLink(page).boundingBox()]);
  if (!hb || !sb || !fb || !ab) throw new Error('a part of the header has no box');
  expect(sb.y).toBeGreaterThan(hb.y); // "под него пише „Всички фирми“"
  expect(fb.x).toBeGreaterThan(hb.x + hb.width); // "вдясно са полето ..."
  expect(ab.x).toBeGreaterThan(fb.x); // К23 "горе вдясно до търсенето"
  expect(Math.abs(ab.y + ab.height / 2 - (fb.y + fb.height / 2))).toBeLessThanOrEqual(20);

  // К23 "единственият оранжев бутон на екрана е „Добави фирма“"; „Отвори“ is dark; „Виж всички (N)“ a link.
  expect(await orangeIn(page)).toEqual([B.addCompany]);
  const inverse = await colourOf(page, 'bg-inverse', 'backgroundColor');
  const todayOpen = rowsIn(todayRegion(page)).first().getByRole('link', { name: B.open, exact: true });
  expect((await lookOf(todayOpen)).bg).toBe(inverse);
  const rowOpen = firmRow(page, TABLO.red).getByRole('link', { name: B.open, exact: true });
  expect((await lookOf(rowOpen)).bg).toBe(inverse);
  const link = await lookOf(seeAll(page, 2));
  expect(link.bg).toBe('rgba(0, 0, 0, 0)');
  expect(link.decoration).toContain('underline');

  // К26
  const table = allFirms(page);
  await expect(table.getByRole('columnheader', { name: B.firm, exact: true })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: B.whatsLeft, exact: true })).toBeVisible();
  const card = await colourOf(page, 'bg-card', 'backgroundColor');
  const surface = await surfaceOf(table);
  expect(surface.bg).toBe(card); // "таблица в бяла карта"
  expect(surface.radius).toBeGreaterThan(0);
  const row = firmRow(page, TABLO.red);
  const name = row.getByText(TABLO.red, { exact: true });
  const eik = row.getByText(B.eik(testEik(8801, 1)), { exact: true });
  await expect(eik).toBeVisible(); // "Под името на фирмата пише „ЕИК 999000113“"
  const [nb, eb] = await Promise.all([name.boundingBox(), eik.boundingBox()]);
  expect((eb?.y ?? 0) > (nb?.y ?? 0)).toBe(true);
  const left = row.getByRole('cell').nth(1); // „Какво остава“
  await expect(left).toContainText(B.label.red); // "чипът със състоянието"
  await expect(left).toContainText(`${B.vat('09.2026')}, ${B.overdueBy(47)}`); // "и до него следващото действие"
  await expect(firmRow(page, TABLO.yellow).getByRole('cell').nth(1)).toContainText(B.label.yellow);
  await expect(firmRow(page, TABLO.green).getByRole('cell').nth(1)).toContainText(B.label.green);
  await expect(rowOpen).toHaveAttribute('href', `/c/${s.red}/tasks`); // "„Отвори“, който води към „Задачи“"

  await name.click(); // "клик на реда прави същото"
  await expect(page).toHaveURL(new RegExp(`/c/${s.red}/tasks$`));
  await page.goBack();
  await firmRow(page, TABLO.green).getByRole('link', { name: B.open, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${s.green}/tasks$`));
  await expect(main(page).getByRole('heading', { level: 1, name: 'Задачи', exact: true })).toBeVisible();

  // К18 "бутон „Добави фирма“, който отваря добавянето на фирма"
  await page.goto(web('/'));
  await addCompanyLink(page).click();
  await expect(page.getByRole('textbox', { name: C.eik, exact: true })).toBeVisible();
});

test('К17, К19, К20, К22, К25: on 30.11.2026 „Следващите 7 дни“ is a white card with „Няма срокове тази седмица.“ and no count; „По-късно“ has „14.12 · ДДС за 11.2026“ with „2 фирми: …“ and links to the deadlines, and „29.12 · обр. 1 и обр. 6 за 11.2026“ with „25.12 е почивен ден“; grey rows with „НАП“', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await tablo();
  const d = await dashboard(s.token, s.maria.workspaceId);
  expect(d.week).toEqual([]); // К19: nothing from 30.11 to 06.12
  const vat = upcomingOf(d.later, 'vat_return', '2026-11');
  expect(vat).toHaveLength(1); // К17 "един ред", not one per company
  expect(vat[0]).toMatchObject({ dueDate: '2026-12-14', daysLeft: 14, reminder: false, movedFrom: null, movedBecause: null, companyCount: 2 });
  expect(names(vat[0]?.companies ?? [])).toEqual([TABLO.green, TABLO.red]); // К17 by name
  const forms = upcomingOf(d.later, 'nra_forms_1_6', '2026-11');
  expect(forms).toHaveLength(1);
  // К20 "при официален празник пише датата и „е почивен ден“": 25.12.2026 (and 26.12, 28.12) are non-working days.
  expect(forms[0]).toMatchObject({ dueDate: '2026-12-29', movedFrom: '2026-12-25', movedBecause: 'holiday', companyCount: 3 });

  await open(page, s.maria);
  const week = weekRegion(page);
  await expect(week.getByRole('heading', { level: 2, name: B.week, exact: true })).toBeVisible();
  await expect(week.getByText(B.noDeadlinesThisWeek, { exact: true })).toBeVisible(); // К19
  await expect(week.getByText(/^\d+ срок/)).toHaveCount(0); // К22 "без срокове брой няма"
  const later = week.getByRole('heading', { level: 3, name: B.later, exact: true });
  await expect(later).toBeVisible(); // К19

  const vatRow = rowWith(week, B.laterTitle('14.12', B.vat('11.2026'))); // К19 "с датата пред името"
  await expect(vatRow).toContainText(B.firms(2, [TABLO.green, TABLO.red])); // К17 "2 фирми: ..."
  await expect(vatRow).not.toContainText('и др.'); // К17 "без „и др.“"
  await expect(vatRow.getByRole('link', { name: TABLO.green, exact: true })).toHaveAttribute('href', `/c/${s.green}/deadlines`); // К17
  await expect(vatRow.getByRole('link', { name: TABLO.red, exact: true })).toHaveAttribute('href', `/c/${s.red}/deadlines`);
  await expect(vatRow.getByRole('link', { name: B.open, exact: true })).toHaveCount(0); // "Отвори" only for one company
  await expect(vatRow.getByText(B.nap, { exact: true })).toBeVisible(); // К25 "„НАП“ за ДДС"
  const formsRow = rowWith(week, B.laterTitle('29.12', B.forms('11.2026')));
  await expect(formsRow).toContainText(B.firms(3, [TABLO.yellow, TABLO.green, TABLO.red])); // К17: three, no „и др.“
  await expect(formsRow).toContainText(B.holiday('25.12')); // К20
  await expect(formsRow.getByText(B.nap, { exact: true })).toBeVisible(); // К25 "„НАП“ за обр. 1 и обр. 6"

  // К25 "бяла карта със заглавие, а вътре сроковете са сиви редове: удебелено заглавие ... под него приглушеният ред"
  const card = await colourOf(page, 'bg-card', 'backgroundColor');
  const muted = await colourOf(page, 'bg-muted', 'backgroundColor');
  const mutedText = await colourOf(page, 'text-muted-foreground', 'color');
  for (const region of [week, todayRegion(page)]) {
    const surface = await surfaceOf(region.getByRole('heading', { level: 2 }));
    expect(surface.bg).toBe(card);
    expect(surface.radius).toBeGreaterThan(0);
  }
  expect((await surfaceOf(vatRow)).bg).toBe(muted);
  const title = vatRow.getByText(B.laterTitle('14.12', B.vat('11.2026')), { exact: true });
  expect(Number(await title.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
  const line = vatRow.getByText(/^2 фирми:/);
  expect(await line.evaluate((el) => getComputedStyle(el).color)).toBe(mutedText);
  // К25 "Надписите на дните са малки, с главни букви"
  const label = await later.evaluate((el) => ({ transform: getComputedStyle(el).textTransform, size: parseFloat(getComputedStyle(el).fontSize) }));
  expect(label.transform).toBe('uppercase');
  expect(label.size).toBeLessThanOrEqual(13);
});

test('К23, ADR-001 §16: axe finds no serious or critical violation on the dashboard, with the filter on and off', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await tablo();
  await open(page, s.maria);
  await expect(firmRow(page, TABLO.red)).toBeVisible();
  expect(await seriousOrCritical(page)).toEqual([]); // "axe в Playwright няма нарушения „serious“ или „critical“ на таблото"
  await tile(page, B.red).click();
  await expect(firmRow(page, TABLO.green)).toHaveCount(0);
  expect(await seriousOrCritical(page)).toEqual([]);
});

// Own seeds ---------------------------------------------------------------------------------------------------------

test('К6: an open blocking or a critical finding makes a company red even without a near deadline; the next action stays the deadline, with the finding behind it', async ({ kantora }) => {
  test.setTimeout(150_000);
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  const critical = await addCompany(token, ws, { name: 'Фирма Критична ЕООД', eik: testEik(8806, 1), startDate: '2026-11-01', vat: true, employees: false });
  const blocking = await addCompany(token, ws, { name: 'Фирма Блокираща ЕООД', eik: testEik(8806, 2), startDate: '2026-11-01', vat: true, employees: false });
  await waitDashboard(token, ws, (d) =>
    [critical, blocking].every((id) => d.companies.items.find((c) => c.companyId === id)?.nextAction?.daysLeft === 14));
  const before = await dashboard(token, ws);
  expect(before.counts).toEqual({ red: 0, yellow: 0, green: 2, total: 2 }); // the deadline is 14 days ahead

  await openFindingWithTask(critical, 'critical', 'Липсва ДДС номер на доставчика');
  await openFindingWithTask(blocking, 'blocking', 'Небалансирана контировка');
  for (const id of [critical, blocking]) expect((await postRefresh(token, id)).status).toBe(202);
  const d = await waitDashboard(token, ws, (x) => x.counts.red === 2, {}, 60_000);
  const byId = (id: string) => d.companies.items.find((c) => c.companyId === id);
  expect(byId(critical)).toMatchObject({
    state: 'red',
    nextAction: { kind: 'vat_return', period: '2026-11', daysLeft: 14, criticalFindings: 1, blockingFindings: 0 },
  }); // К6 "дори без близък срок"
  expect(byId(blocking)).toMatchObject({ state: 'red', nextAction: { daysLeft: 14, blockingFindings: 1, criticalFindings: 0 } });
});

test('К7, К8, К17: with 12 red companies „Днес“ shows 10, the passed 09.2026 above the 10.2026 ones, these by name, no green one; „Виж всички (12)“ filters the list to them; „Отвори“ opens the deadlines; „14.12 · ДДС за 11.2026“ is one row with „12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.“, a deadline of one company has its name and „Отвори“', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const maria = await kantora({ ...MARIA, name: 'Кантора Табло', emailDomain: 'kantora-tablo.test' });
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  // Фирма А to Фирма Л: start 01.10.2026, ДДС, no employees: "ДДС за 10.2026, изтекъл преди 14 дни" (16.11.2026).
  const letters = ['А ЕООД', 'Б ООД', 'В ЕООД', 'Г ЕООД', 'Д ООД', 'Е ЕООД', 'Ж ЕООД', 'З ООД', 'И ЕООД', 'К ЕООД', 'Л ООД'];
  const ids = new Map<string, string>();
  // Made in the reverse order of the names, so that the order of „Днес“ is not the order of the creation.
  for (const [i, l] of [...letters.entries()].reverse()) {
    ids.set(`Фирма ${l}`, await addCompany(token, ws, { name: `Фирма ${l}`, eik: testEik(8807, i + 1), startDate: '2026-10-01', vat: true, employees: false }));
  }
  // Фирма М: start 01.09.2026: "ДДС за 09.2026, изтекъл преди 47 дни". Фирма Н: green, no ДДС, with employees: only
  // "обр. 1 и обр. 6 за 11.2026" (29.12.2026), a deadline of one company.
  const m = await addCompany(token, ws, { name: 'Фирма М ЕООД', eik: testEik(8807, 20), startDate: '2026-09-01', vat: true, employees: false });
  const n = await addCompany(token, ws, { name: 'Фирма Н ЕООД', eik: testEik(8807, 21), startDate: '2026-11-01' });
  // A company not refreshed yet counts as green, so Фирма Н is waited for by its own deadline.
  const d = await waitDashboard(token, ws, (x) => x.counts.red === 12 && stateOf(x, 'Фирма Н ЕООД') === 'green' &&
    upcomingOf(x.later, 'vat_return', '2026-11')[0]?.companyCount === 12 &&
    upcomingOf(x.later, 'nra_forms_1_6', '2026-11').length === 1, {}, 90_000);

  const expectedToday = ['Фирма М ЕООД', ...letters.slice(0, 9).map((l) => `Фирма ${l}`)];
  expect(d.counts).toEqual({ red: 12, yellow: 0, green: 1, total: 13 });
  expect(names(d.today)).toEqual(expectedToday); // К7: 10 of 12; 09.2026 first; the same deadline by name
  expect(d.today[0]?.nextAction).toMatchObject({ kind: 'vat_return', period: '2026-09', daysLeft: -47 });
  expect(d.today[1]?.nextAction).toMatchObject({ kind: 'vat_return', period: '2026-10', daysLeft: -14 });
  expect(names(d.today)).not.toContain('Фирма Н ЕООД'); // К7 "Зелена фирма не е в „Днес“"
  const work = await allCompanies(token, ws, { state: 'red_yellow' });
  expect(names(work).sort()).toEqual([...letters.map((l) => `Фирма ${l}`), 'Фирма М ЕООД'].sort()); // К7 "Виж всички (12)"
  const vat = upcomingOf(d.later, 'vat_return', '2026-11');
  expect(vat).toHaveLength(1); // К17 "срокът е един ред"
  expect(vat[0]?.companyCount).toBe(12);
  expect(names(vat[0]?.companies ?? [])).toEqual(['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД']); // К17 "първите три по име"
  const forms = upcomingOf(d.later, 'nra_forms_1_6', '2026-11');
  expect(forms[0]).toMatchObject({ companyCount: 1, companies: [{ companyId: n, companyName: 'Фирма Н ЕООД' }] });

  await open(page, maria);
  const today = todayRegion(page);
  await expect(rowsIn(today)).toHaveCount(10); // К7
  await expect(rowsIn(today).nth(0)).toContainText('Фирма М ЕООД');
  await expect(rowsIn(today).nth(0)).toContainText(`${B.vat('09.2026')}, ${B.overdueBy(47)}`); // К7
  await expect(rowsIn(today).nth(1)).toContainText('Фирма А ЕООД');
  await expect(rowsIn(today).nth(1)).toContainText(`${B.vat('10.2026')}, ${B.overdueBy(14)}`); // К7
  await expect(rowsIn(today).nth(0)).toContainText(B.label.red);
  await expect(today.getByText('Фирма Н ЕООД')).toHaveCount(0); // К7
  await expect(today.getByText('Фирма К ЕООД')).toHaveCount(0); // the 11th and 12th wait under „Виж всички“

  // К17 on the screen
  const week = weekRegion(page);
  const vatRow = rowWith(week, B.laterTitle('14.12', B.vat('11.2026')));
  await expect(vatRow).toContainText(B.firms(12, ['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД'])); // "... и др."
  for (const nm of ['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД']) {
    await expect(vatRow.getByRole('link', { name: nm, exact: true })).toHaveAttribute('href', `/c/${ids.get(nm) ?? ''}/deadlines`);
  }
  const formsRow = rowWith(week, B.laterTitle('29.12', B.forms('11.2026')));
  await expect(formsRow).toContainText('Фирма Н ЕООД'); // "на реда е името ѝ"
  await expect(formsRow.getByRole('link', { name: 'Фирма Н ЕООД', exact: true })).toHaveCount(0);
  await expect(formsRow.getByRole('link', { name: B.open, exact: true })).toHaveAttribute('href', `/c/${n}/deadlines`); // "и бутон „Отвори“"

  // К7 "„Виж всички (12)“ филтрира списъка до червените и жълтите"
  await seeAll(page, 12).click();
  await expect.poll(() => firmRowCount(page)).toBe(12);
  await expect(firmRow(page, 'Фирма Н ЕООД')).toHaveCount(0);
  await expect(firmRow(page, 'Фирма Л ООД')).toBeVisible();

  // К8 "„Отвори“ на ред в „Днес“ отваря сроковете на фирмата"
  await rowsIn(today).nth(0).getByRole('link', { name: B.open, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/c/${m}/deadlines$`));
});

test('К10: the search finds a part of the name in any case or a part of the ЕИК, in the api and on the screen; the green companies are by name', async ({ page, kantora }) => {
  test.setTimeout(120_000);
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  // Three green companies without deadlines (no ДДС, no employees), made out of the order of their names.
  for (const [name, eik] of [['Фирма В ЕООД', EIK.firmaV], ['Фирма А ЕООД', EIK.firmaA], ['Фирма Б ООД', EIK.firmaB]] as const) {
    await addCompany(token, ws, { name, eik, startDate: '2026-11-01', employees: false });
  }
  const all = await waitDashboard(token, ws, (d) => d.counts.total === 3 && d.counts.green === 3);
  expect(names(all.companies.items)).toEqual(['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД']); // К10 "Зелените ... по име"
  const found = async (q: string) => names((await dashboard(token, ws, { q })).companies.items);
  expect(await found('фирма а')).toEqual(['Фирма А ЕООД']); // К10 "(част от името, без значение главни или малки букви)"
  expect(await found('ФИРМА Б')).toEqual(['Фирма Б ООД']);
  expect(await found(EIK.firmaV)).toEqual(['Фирма В ЕООД']); // К10 "или по ЕИК"
  expect(await found(EIK.firmaV.slice(0, 5))).toEqual(['Фирма В ЕООД']); // a part of the ЕИК
  expect((await dashboard(token, ws, { q: 'фирма а' })).counts.total).toBe(3); // the tiles count all

  await open(page, maria);
  await expect.poll(() => firmNames(page, ['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД'])).toEqual(['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД']);
  await searchField(page).fill('фирма а');
  await expect.poll(() => firmNames(page, ['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД'])).toEqual(['Фирма А ЕООД']); // К10
  await searchField(page).fill(EIK.firmaB);
  await expect.poll(() => firmNames(page, ['Фирма А ЕООД', 'Фирма Б ООД', 'Фирма В ЕООД'])).toEqual(['Фирма Б ООД']); // К10
});

test('К11: a member with an access to one of three companies sees and counts only it; a company of another workspace is not seen or counted; the dashboard of another workspace is 403', async ({ page, kantora }) => {
  test.setTimeout(150_000);
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  const a = await addCompany(token, ws, { name: 'Фирма А ЕООД', eik: EIK.firmaA, startDate: '2026-09-01', vat: true });
  await addCompany(token, ws, { name: 'Фирма Б ООД', eik: EIK.firmaB, startDate: '2026-11-01' });
  await addCompany(token, ws, { name: 'Фирма В ЕООД', eik: EIK.firmaV, startDate: '2026-10-01', vat: true });
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await addCompany(ivanToken, ivan.workspaceId, { name: 'Фирма Г ЕООД', eik: EIK.firmaG, startDate: '2026-11-01', vat: true });
  const georgi = await personWithoutWorkspace('Георги Тестов', 'georgi');
  await memberOf(maria, georgi, [a]);
  await waitDashboard(token, ws, (d) => stateOf(d, 'Фирма А ЕООД') === 'red');

  const mine = await dashboard(token, ws);
  expect(mine.counts.total).toBe(3);
  const everywhere = (d: Dashboard) => [
    ...names(d.companies.items), ...names(d.today), ...[...d.week, ...d.later].flatMap((u) => names(u.companies)),
  ];
  expect(everywhere(mine)).not.toContain('Фирма Г ЕООД'); // К11 "фирма от друга кантора не се вижда"

  const georgiToken = await tokenFor(georgi);
  const his = await dashboard(georgiToken, ws);
  expect(names(his.companies.items)).toEqual(['Фирма А ЕООД']); // К11 "показват само тях"
  expect(his.counts).toEqual({ red: 1, yellow: 0, green: 0, total: 1 }); // "и броячите"
  expect(names(his.today)).toEqual(['Фирма А ЕООД']);
  for (const u of [...his.week, ...his.later]) {
    expect(u.companyCount, `${u.ruleCode} ${u.period}`).toBe(1); // the deadlines too count only his company
    expect(names(u.companies)).toEqual(['Фирма А ЕООД']);
  }
  expect(everywhere(his)).not.toContain('Фирма В ЕООД');

  expect((await getDashboard(token, ivan.workspaceId)).status).toBe(403); // К11 "Заявка ... на чужда кантора връща 403"
  expect((await getDashboard(georgiToken, ivan.workspaceId)).status).toBe(403);
  expect((await getDashboard(ivanToken, ws)).status).toBe(403);

  await open(page, georgi);
  await expect(tile(page, B.red, 1)).toBeVisible(); // К11 on the screen
  await expect(tile(page, B.yellow, 0)).toBeVisible();
  await expect(tile(page, B.green, 0)).toBeVisible();
  await expect(firmRow(page, 'Фирма А ЕООД')).toBeVisible();
  await expect.poll(() => firmRowCount(page)).toBe(1);
});

test('К12, К24: no companies: „Още нямаш фирми“ and „Добави фирма“; no red or yellow: „Днес няма спешна работа“ and a white „Спешно 0“; no match: „Няма фирми по търсенето“', async ({ page, kantora }) => {
  test.setTimeout(120_000);
  const maria = await kantora(MARIA);
  await page.goto(web('/'));
  await logIn(page, maria);
  await toDashboard(page); // INV-211: a workspace without companies lands on „Добави първата си фирма“
  await expect(main(page).getByText(B.noCompanies, { exact: true })).toBeVisible(); // К12
  await expect(addCompanyLink(page)).toBeVisible(); // К12

  await seedFast(maria, [{ name: 'Фирма Зелена ЕООД', eik: testEik(8812, 1), state: 'green' }]);
  await page.reload();
  await expect(firmRow(page, 'Фирма Зелена ЕООД')).toBeVisible();
  await expect(todayRegion(page).getByText(B.noWorkToday, { exact: true })).toBeVisible(); // К12
  await expect(tile(page, B.red, 0)).toBeVisible();
  await page.mouse.move(0, 0);
  const card = await colourOf(page, 'bg-card', 'backgroundColor');
  const zero = await lookOf(tile(page, B.red));
  expect([zero.bg, zero.image]).toEqual([card, 'none']); // К24 "при 0 е бяла като другите"

  await searchField(page).fill('няма такава');
  await expect(main(page).getByText(B.noMatch, { exact: true })).toBeVisible(); // К12
  await expect(firmRow(page, 'Фирма Зелена ЕООД')).toHaveCount(0);
});

test('К13: with 300 made-up companies the dashboard answers within 500 ms in 95 of 100 requests; the list is virtual and takes the next 100 near its end', async ({ page, kantora }) => {
  test.setTimeout(240_000);
  const maria = await kantora(MARIA);
  const pad = (i: number) => String(i).padStart(3, '0');
  // The counts of the task's example: 4 red, 37 yellow, 259 green.
  const list = Array.from({ length: 300 }, (_, k) => {
    const i = k + 1;
    return { name: `Фирма ${pad(i)} ЕООД`, eik: testEik(8813, i), state: i <= 4 ? ('red' as const) : i <= 41 ? ('yellow' as const) : ('green' as const) };
  });
  await seedFast(maria, list);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;

  const first = await dashboard(token, ws);
  expect(first.counts).toEqual({ red: 4, yellow: 37, green: 259, total: 300 });
  expect(first.companies.items).toHaveLength(100); // ADR-001 §15 "на страници по 100"
  expect(first.companies.nextCursor).not.toBeNull();
  const all = await allCompanies(token, ws);
  expect(new Set(all.map((c) => c.companyId)).size).toBe(300);
  expect(names(all.slice(0, 4))).toEqual(['Фирма 001 ЕООД', 'Фирма 002 ЕООД', 'Фирма 003 ЕООД', 'Фирма 004 ЕООД']);
  expect(names(all.slice(41))).toEqual(list.slice(41).map((c) => c.name)); // the green ones by name
  expect(upcomingOf(first.later, 'vat_return', '2026-11')[0]?.companyCount).toBe(300);

  // К13 "до 500 ms в 95 от 100 заявки"
  await dashboard(token, ws); // the first request of a connection is not the one measured
  const times: number[] = [];
  for (let i = 0; i < 100; i += 1) {
    const start = performance.now();
    const r = await getDashboard(token, ws);
    times.push(performance.now() - start);
    expect(r.status).toBe(200);
  }
  times.sort((x, y) => x - y);
  expect(times[94], `the 95th of 100 sorted times; all: ${times.map((t) => Math.round(t)).join(' ')}`).toBeLessThanOrEqual(500);

  // К13 "Списъкът е виртуален и тегли следващите 100, когато стигна близо до края"
  const cursors: string[] = [];
  page.on('request', (r) => {
    if (!r.url().includes(`/workspaces/${ws}/dashboard`)) return;
    const c = new URL(r.url()).searchParams.get('cursor');
    if (c !== null) cursors.push(c);
  });
  await open(page, maria);
  await expect(firmRow(page, 'Фирма 001 ЕООД')).toBeVisible();
  expect(await firmRowCount(page)).toBeLessThan(100); // only the rows near the screen are in the page
  expect(cursors).toEqual([]); // the next page waits for the end of the list
  await expect
    .poll(
      async () => {
        await page.evaluate(() => window.scrollBy(0, 3000));
        return firmRow(page, 'Фирма 300 ЕООД').count();
      },
      { timeout: 90_000, intervals: [300] },
    )
    .toBeGreaterThan(0);
  expect(cursors).toContain('100');
  expect(cursors).toContain('200');
  expect(await firmRowCount(page)).toBeLessThan(150);
});

test('К14: while the dashboard is open a state changed on the server shows within 60 s without a reload, and at once on the return to the tab', async ({ page, kantora }) => {
  test.setTimeout(120_000);
  const maria = await kantora(MARIA);
  const [id] = await seedFast(maria, [{ name: 'Фирма Жива ЕООД', eik: testEik(8814, 1), state: 'green' }]);
  if (id === undefined) throw new Error('no company');
  await open(page, maria);
  await expect(tile(page, B.green, 1)).toBeVisible();
  await expect(tile(page, B.red, 0)).toBeVisible();
  await page.evaluate(() => Object.assign(window, { inv88SamePage: true }));
  // The 60 s are counted from the last answer: the first requests of the screen have ended.
  await page.waitForLoadState('networkidle');

  await setState(id, 'red');
  await page.clock.fastForward(60_000); // "до 60 s"
  await expect(tile(page, B.red, 1)).toBeVisible(); // К14
  await expect(firmRow(page, 'Фирма Жива ЕООД')).toContainText(B.label.red);
  expect(await page.evaluate(() => 'inv88SamePage' in window)).toBe(true); // "без презареждане"

  // "при връщане в таба се опреснява веднага"
  const visibility = (state: 'hidden' | 'visible') =>
    page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    }, state);
  await visibility('hidden');
  await setState(id, 'yellow');
  await visibility('visible');
  await expect(tile(page, B.yellow, 1)).toBeVisible({ timeout: 5_000 }); // К14 "веднага", without the 60 s
  expect(await page.evaluate(() => 'inv88SamePage' in window)).toBe(true);
});

test('К15: on a phone (375 × 812) the dashboard is read only and the page does not scroll sideways', async ({ page, kantora }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 375, height: 812 });
  const maria = await kantora(MARIA);
  await seedFast(maria, [
    { name: 'Фирма с дълго име на клиента за телефона Червена ЕООД', eik: testEik(8815, 1), state: 'red' },
    { name: 'Фирма Жълта ООД', eik: testEik(8815, 2), state: 'yellow' },
    { name: 'Фирма Зелена ЕООД', eik: testEik(8815, 3), state: 'green' },
  ]);
  await open(page, maria);
  await expect(firmRow(page, 'Фирма Зелена ЕООД')).toBeVisible();
  await expect(tile(page, B.red, 1)).toBeVisible();
  await expect(weekRegion(page)).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false); // К15 "не се превърта настрани"
  // К15 "само за четене": nothing on the dashboard changes data. Its buttons only filter the list (the tiles,
  // „Виж всички (N)“); everything else is a link to another screen (the adding of a firm works on a phone too, INV-210
  // К11) or the search.
  const buttons = await main(page).getByRole('button').allInnerTexts();
  for (const b of buttons) {
    expect(/^(Спешно|Има работа|Наред)\s*\d/.test(b) || /^Виж всички \(\d+\)$/.test(b.trim()), b).toBe(true);
  }
  expect(await main(page).locator('form, input:not([type="search"]), textarea, select').count()).toBe(0);
});

// The clock --------------------------------------------------------------------------------------------------------

test('К5, К9, К22: ДДС за 11.2026 (14.12.2026) not submitted: green on 06.12, yellow on 07.12 and 10.12, red on 11.12, always with the label; on 08.12 „Следващите 7 дни“ has one row „ДДС за 11.2026“ under „пн 14.12“ with the count and „1 срок“; on 25.06.2027 „ГДД за 2026“ is there with „напомняне“ and a company with only that reminder stays green', { tag: '@clock' }, async ({ page, kantora, clock }) => {
  test.setTimeout(240_000);
  await clock.set(new Date(DEFAULT_NOW));
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  const ZELENA = 'Фирма Зелена ЕООД';
  const VTORA = 'Фирма Втора ЕООД';
  const BEZ = 'Фирма Без ДДС ООД';
  const zelena = await addCompany(token, ws, { name: ZELENA, eik: testEik(8805, 1), startDate: '2026-11-01', vat: true, employees: false });
  await addCompany(token, ws, { name: VTORA, eik: testEik(8805, 2), startDate: '2026-11-01', vat: true, employees: false });
  const bez = await addCompany(token, ws, { name: BEZ, eik: testEik(8805, 3), startDate: '2026-11-01', employees: false });
  await waitDashboard(token, ws, (d) => companyOf(d, ZELENA)?.nextAction?.daysLeft === 14 && companyOf(d, VTORA)?.nextAction?.daysLeft === 14);

  // The refresh of `id` on that day (the night does the same, ADR-002 §6), then the dashboard.
  async function refreshedOn(local: string, id: string): Promise<Dashboard> {
    await clock.set(sofia(local));
    const r = await postRefresh(token, id);
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    const jobId = (r.body as { jobId?: string } | null)?.jobId ?? '';
    await expect.poll(async () => (await getJob(token, id, jobId)).body as { status?: string } | null, { timeout: 30_000 })
      .toMatchObject({ status: 'succeeded' });
    return dashboard(token, ws);
  }

  let shown = false; // the browser is logged in after the first look
  const look = async () => {
    if (shown) {
      await page.goto(web('/'));
      await expect(main(page).getByRole('heading', { level: 1, name: B.title, exact: true })).toBeVisible();
    } else {
      await open(page, maria);
      shown = true;
    }
  };
  try {
    for (const [local, state, days] of [
      ['2026-12-06T10:00', 'green', 8],
      ['2026-12-07T10:00', 'yellow', 7],
      ['2026-12-08T10:00', 'yellow', 6],
      ['2026-12-10T10:00', 'yellow', 4],
      ['2026-12-11T10:00', 'red', 3],
    ] as const) {
      const d = await refreshedOn(local, zelena);
      expect(companyOf(d, ZELENA)?.state, local).toBe(state); // К5
      expect(companyOf(d, ZELENA)?.nextAction, local).toMatchObject({ kind: 'vat_return', period: '2026-11', daysLeft: days });

      if (local.startsWith('2026-12-08')) {
        // К9 "под 14.12.2026 има един ред „ДДС за 11.2026“ с броя на фирмите с този срок и първите три имена"
        const rows = upcomingOf(d.week, 'vat_return', '2026-11');
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ dueDate: '2026-12-14', daysLeft: 6, reminder: false, companyCount: 2 });
        expect(names(rows[0]?.companies ?? [])).toEqual([VTORA, ZELENA]);
        await look();
        const week = weekRegion(page);
        await expect(week.getByRole('heading', { level: 3, name: 'пн 14.12', exact: true })).toBeVisible(); // К9, К19
        const row = rowWith(week, B.vat('11.2026'));
        await expect(row).toHaveCount(1); // "един ред"
        await expect(row).toContainText(B.firms(2, [VTORA, ZELENA])); // К9 (К17)
        await expect(week.getByText(B.deadlineCount(1), { exact: true })).toBeVisible(); // К22 "при един пише „1 срок“"
        await expect(firmRow(page, ZELENA)).toContainText(B.label.yellow); // К5 "Цветът винаги е с надписа"
      }
      if (local.startsWith('2026-12-11')) {
        await look();
        await expect(firmRow(page, ZELENA)).toContainText(B.label.red); // К5
      }
    }

    // К9 "Когато днес е 25.06.2027, тогава там е и „ГДД за 2026“ с „напомняне“, а фирма само с това напомняне остава
    // зелена." Фирма Без ДДС ООД: no VAT, no employees: no legal deadline, only the reminders.
    const d = await refreshedOn('2027-06-25T10:00', bez);
    expect(companyOf(d, BEZ)?.state).toBe('green');
    expect(companyOf(d, BEZ)?.nextAction).toBeNull();
    const gdd = upcomingOf(d.week, 'cit_annual_return', '2026-12');
    expect(gdd).toHaveLength(1);
    expect(gdd[0]).toMatchObject({ reminder: true, dueDate: '2027-06-30', daysLeft: 5 });
    expect(names(gdd[0]?.companies ?? [])).toContain(BEZ);
  } finally {
    await clock.set(new Date(DEFAULT_NOW));
  }
});

test('К20: a deadline moved off a Saturday or a Sunday says why: „ДДС за 10.2026“ on 16.11.2026 with 14.11 (Saturday), „обр. 1 и обр. 6 за 09.2026“ on 26.10.2026 with 25.10 (Sunday); one on its own day says nothing', { tag: '@clock' }, async ({ kantora, clock }) => {
  test.setTimeout(150_000);
  await clock.set(new Date(DEFAULT_NOW));
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const ws = maria.workspaceId;
  const oct = await addCompany(token, ws, { name: 'Фирма Октомври ЕООД', eik: testEik(8820, 1), startDate: '2026-10-01', vat: true, employees: false });
  const sep = await addCompany(token, ws, { name: 'Фирма Септември ООД', eik: testEik(8820, 2), startDate: '2026-09-01' });
  await waitDeadlines(token, oct, (x) => x.some((d) => short(d) === 'vat_return 2026-10 2026-11-16'));
  await waitDeadlines(token, sep, (x) => x.some((d) => short(d) === 'nra_forms_1_6 2026-09 2026-10-26'));
  try {
    await clock.set(sofia('2026-11-10T10:00'));
    const nov = await dashboard(token, ws);
    expect(upcomingOf(nov.week, 'vat_return', '2026-10')[0]).toMatchObject({
      dueDate: '2026-11-16', daysLeft: 6, movedFrom: '2026-11-14', movedBecause: 'saturday',
    }); // К20 "„14.11 е събота“"
    expect(upcomingOf(nov.later, 'nra_forms_1_6', '2026-10')[0]).toMatchObject({
      dueDate: '2026-11-25', movedFrom: null, movedBecause: null,
    }); // 25.11.2026 is a Wednesday: not moved

    await clock.set(sofia('2026-10-20T10:00'));
    const oct20 = await dashboard(token, ws);
    expect(upcomingOf(oct20.week, 'nra_forms_1_6', '2026-09')[0]).toMatchObject({
      dueDate: '2026-10-26', daysLeft: 6, movedFrom: '2026-10-25', movedBecause: 'sunday',
    }); // К20 "„25.10 е неделя“"
  } finally {
    await clock.set(new Date(DEFAULT_NOW));
  }
});
