// INV-210 "Добавяне на фирма: стъпка „ЕИК → Намери“ по прототипа": the criteria that need a real browser and the real
// stack. К11: the two steps with the keyboard only, the visible focus, the focus after "Намери", axe and 375 px. К14: the
// toast, a dark pill at the bottom in the middle that goes away by itself, over the screen of К7. К4 and К6 once more
// against the real api. К1–К8, К12 and К13 are in apps/web/src/screens/company-new/company-new-screen.test.tsx; К9 and
// К10 are the scenarios S-03 and S-04.
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import type { LoginCredentials } from '../support/kantora';
import { box, C, CARD_URL, companiesOf, EIK, findButton, findEik, foundValue, openAddCompany, saveButton } from '../support/companies';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };

async function addCompanyPage(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
  await openAddCompany(page);
}

// ADR-001 §16: "axe ... в Playwright; CI спира при нарушение serious или critical".
async function seriousOrCritical(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);
}

// ADR-001 §16 "Фокусът се вижда": the element with the focus matches :focus-visible and looks different from itself
// without the focus (its outline, ring or edge).
async function focusIsVisible(page: Page): Promise<{ ok: boolean; what: string }> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el === document.body) return { ok: false, what: 'the focus is on <body>' };
    const look = (e: HTMLElement) => {
      const s = getComputedStyle(e);
      return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationColor].join('|');
    };
    const what = `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
    const focused = look(el);
    const visible = el.matches(':focus-visible');
    el.blur();
    const unfocused = look(el);
    el.focus();
    return { ok: visible && focused !== unfocused, what };
  });
}

async function focusedLabel(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return '';
    const id = el.getAttribute('id');
    const label = id === null ? null : document.querySelector(`label[for="${id}"]`);
    return (label?.textContent ?? el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
  });
}

async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

test('К11: the two steps with the keyboard only: the focus is visible, after "Намери" it is on the first empty field, and axe finds nothing "serious" or "critical"', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addCompanyPage(page, maria);
  expect(await seriousOrCritical(page)).toEqual([]); // К11: the step "ЕИК"

  // The step "ЕИК" with the keyboard: Tab reaches the field and "Намери", each with a visible focus.
  await page.getByRole('link', { name: 'Табло', exact: true }).focus();
  const problems: string[] = [];
  const seen: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    await page.keyboard.press('Tab');
    const r = await focusIsVisible(page);
    if (!r.ok) problems.push(`step "ЕИК": no visible focus on ${r.what}`);
    seen.push(await focusedLabel(page));
  }
  expect(seen).toEqual([C.eik, C.find]);

  // VIES has no data for Фирма Д: the first empty field is "Име".
  await box(page, C.eik).focus();
  await page.keyboard.type(EIK.firmaD);
  await page.keyboard.press('Enter'); // К3: Enter in the field is "Намери"
  await expect(page.getByText(C.viesNoData, { exact: true })).toBeVisible();
  await expect(box(page, C.name)).toBeFocused(); // К11: "след „Намери“ фокусът е на първото празно поле"
  expect(await seriousOrCritical(page)).toEqual([]); // К11: the step "Данни" by hand

  // The step "Данни" with the keyboard: from "Друг ЕИК" to "Запиши", every stop shows the focus.
  await page.getByRole('button', { name: C.otherEik, exact: true }).focus();
  let reachedSave = false;
  for (let i = 0; i < 30 && !reachedSave; i += 1) {
    const r = await focusIsVisible(page);
    if (!r.ok) problems.push(`step "Данни": no visible focus on ${r.what}`);
    reachedSave = (await focusedLabel(page)) === C.save;
    if (!reachedSave) await page.keyboard.press('Tab');
  }
  expect(reachedSave).toBe(true); // "Запиши" is reached with Tab
  expect(problems).toEqual([]); // К11: "фокусът се вижда"

  // "Друг ЕИК" with the keyboard goes back to the field "ЕИК", empty and with the focus (К4).
  await page.getByRole('button', { name: C.otherEik, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(box(page, C.eik)).toHaveValue('');
  await expect(box(page, C.eik)).toBeFocused();
  await expect(box(page, C.name)).toHaveCount(0);

  // VIES gives Фирма Г: the name and the VAT number are filled, so the first empty field is "ДДС регистрация от".
  await page.keyboard.type(EIK.firmaG);
  await page.keyboard.press('Enter');
  await expect(page.getByText(C.found, { exact: true })).toBeVisible();
  await expect(box(page, C.vatRegisteredFrom)).toBeFocused(); // К11
  expect(await seriousOrCritical(page)).toEqual([]); // К11: the step "Данни" with what was found

  // The whole way with the keyboard ends with a saved company (Enter in a field of the step "Данни" is "Запиши").
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(CARD_URL);
  expect((await companiesOf(maria.workspaceId)).map((r) => r.name)).toEqual(['Фирма Г ЕООД']);
});

test('К11: at 375 px neither step scrolls sideways', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await page.setViewportSize({ width: 375, height: 812 });
  await addCompanyPage(page, maria);
  expect(await scrollsSideways(page)).toBe(false); // the step "ЕИК"
  await findEik(page, EIK.firmaG);
  await expect(foundValue(page, 'Адрес')).toHaveText('ул. Тестова 1, 1000 София');
  expect(await scrollsSideways(page)).toBe(false); // the step "Данни" with what was found
  await page.getByRole('button', { name: C.otherEik, exact: true }).click();
  await findEik(page, EIK.firmaE);
  await expect(page.getByText(C.viesDown, { exact: true })).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false); // the step "Данни" by hand
});

test('К14: "Фирма Г ЕООД е добавена." is a dark pill at the bottom in the middle, over the screen I land on (К6, К7), and goes away by itself', async ({ page, kantora }) => {
  const maria = await kantora(MARIA);
  await addCompanyPage(page, maria);
  await findEik(page, EIK.firmaG);
  await expect(findButton(page)).toHaveCount(0);
  await saveButton(page).click();

  const toast = page.locator('[data-sonner-toast]', { hasText: C.added('Фирма Г ЕООД') });
  await expect(toast).toBeVisible(); // К6
  await expect(page).toHaveURL(CARD_URL); // К7: "Документи" is not in the menu of the company yet, so the card
  await expect(toast).toBeVisible(); // К14: over the screen I land on
  await expect(page.getByText(C.keptSince('01.11.2026'), { exact: true })).toBeVisible(); // К7: "както досега"

  const viewport = page.viewportSize();
  const rect = await toast.boundingBox();
  if (viewport === null || rect === null) throw new Error('no viewport or no toast');
  expect(Math.abs(rect.x + rect.width / 2 - viewport.width / 2)).toBeLessThan(8); // in the middle
  expect(rect.y).toBeGreaterThan(viewport.height * 0.75); // at the bottom
  const look = await toast.evaluate((el) => {
    const probe = document.createElement('div');
    probe.className = 'bg-inverse';
    document.body.append(probe);
    const inverse = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const s = getComputedStyle(el);
    return { inverse, background: s.backgroundColor, radius: parseFloat(s.borderTopLeftRadius), height: el.getBoundingClientRect().height };
  });
  expect(look.background).toBe(look.inverse); // the dark colour of the theme (the token `inverse`)
  expect(look.radius).toBeGreaterThanOrEqual(look.height / 2); // a pill

  await expect(toast).toHaveCount(0, { timeout: 10_000 }); // К14: "изчезва само след няколко секунди"
  await expect(page).toHaveURL(CARD_URL);
});
