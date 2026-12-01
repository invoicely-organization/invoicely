// INV-111: the common parts of the forms in a real browser (Playwright, ADR-001 §16, §18): К7 (the calendar in
// Europe/Sofia and America/Los_Angeles, through 25.10.2026 and 31.10.2026), К10 (the real Tab of a browser in
// ConfirmDialog), К11 (arrows and Enter) and К12 (every part with the keyboard only: the focus is visible everywhere,
// axe finds nothing "serious" or "critical").
//
// The parts are not on a screen yet (the forms are other tasks), so the test writes a small page that uses them, builds
// it with the Vite config of apps/web and serves it with `vite preview`. The page lives in apps/web/.e2e-inv111-*/
// (git-ignored, ignored by ESLint, removed after the run) so that it resolves the dependencies of apps/web.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports MoneyInput, DecimalInput, DateInput, FormField, FormErrorSummary,
//   applyApiErrors, ConfirmDialog and Combobox with the props in the unit tests next to them
//   (apps/web/src/shared/components/*.test.tsx); FormField gives its child `id`, `aria-invalid` and `aria-describedby`,
//   and every field takes them.
// - DateInput has one button that opens the calendar; the calendar is a "grid" or is inside a "dialog"; it opens on the
//   month of the value; each day is a button (or a gridcell) whose text is the day number; Esc closes it.
// - Combobox: role "combobox" on the field, role "option" on the suggestions.
// - ConfirmDialog: role "dialog" or "alertdialog".
// - axe runs from `@axe-core/playwright` (a root devDependency since INV-100).
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(root, 'apps/web');
const WAIT = 15_000;

// The texts of the criteria and of "Какво правим".
const T = {
  amount: 'Сума',
  quantity: 'Количество',
  issueDate: 'Дата на документа',
  counterparty: 'Контрагент',
  check: 'Провери',
  issue: 'Издай фактура 0000000417',
  action: 'Издай', // "Какво правим", ConfirmDialog: „Издай“
  cancel: 'Откажи', // "Какво правим", ConfirmDialog: „Откажи“
  quantityError: 'Количеството е по-голямо от 0', // К9
  summaryOne: 'Има 1 грешка във формата', // К9
};

// ---------------------------------------------------------------------------------------------------------------
// The page with the parts: a made-up invoice form.

const HARNESS_HTML = `<!doctype html>
<html lang="bg">
  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>INV-111</title></head>
  <body><div id="root"></div><script type="module" src="./main.tsx"></script></body>
</html>
`;

const HARNESS_CSS = `@import '../src/shared/ui/theme.css';
@source '../src';
`;

const HARNESS_TSX = `import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Controller, useForm } from 'react-hook-form';
import {
  applyApiErrors, Combobox, ConfirmDialog, DateInput, DecimalInput, FormErrorSummary, FormField, MoneyInput,
} from '../src/shared/components';
import { Button } from '../src/shared/ui/button';
import './harness.css';

const PARTIES = [
  { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a81', label: 'Климатех ООД', description: 'ЕИК 204567893' },
  { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a82', label: 'Клиника Света Анна АД', description: 'ЕИК 131234568' },
  { value: '0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a83', label: 'Кливия Трейд ЕООД', description: 'ЕИК 206789012' },
];
const search = async (q) => PARTIES.filter((p) => p.label.toLowerCase().includes(q.toLowerCase()));
const errorOf = (s) => (s.error?.message ? { error: s.error.message } : {});

function Harness() {
  const form = useForm({ defaultValues: { amount: null, quantity: null, issueDate: '2026-10-01', counterparty: null } });
  const [open, setOpen] = useState(false);
  const [issued, setIssued] = useState(0);
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">Фактура 0000000417</h1>
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
        <FormErrorSummary errors={form.formState.errors} />
        <Controller control={form.control} name="amount" render={({ field, fieldState }) => (
          <FormField name="amount" label="${T.amount}" {...errorOf(fieldState)}><MoneyInput {...field} /></FormField>
        )} />
        <Controller control={form.control} name="quantity" render={({ field, fieldState }) => (
          <FormField name="quantity" label="${T.quantity}" {...errorOf(fieldState)}><DecimalInput {...field} /></FormField>
        )} />
        <div data-testid="date-field">
          <Controller control={form.control} name="issueDate" render={({ field, fieldState }) => (
            <FormField name="issueDate" label="${T.issueDate}" {...errorOf(fieldState)}><DateInput {...field} /></FormField>
          )} />
        </div>
        <Controller control={form.control} name="counterparty" render={({ field, fieldState }) => (
          <FormField name="counterparty" label="${T.counterparty}" {...errorOf(fieldState)}>
            <Combobox value={field.value} onChange={field.onChange} search={search} onAddNew={() => undefined} />
          </FormField>
        )} />
        <p>Дата: <output data-testid="date-value">{form.watch('issueDate') ?? ''}</output></p>
        <div className="flex gap-2">
          <Button type="button" variant="outline"
            onClick={() => applyApiErrors(form, [{ path: 'quantity', message: '${T.quantityError}' }])}>${T.check}</Button>
          <Button type="button" onClick={() => setOpen(true)}>${T.issue}</Button>
        </div>
        <p>Издадени: <output data-testid="issued">{String(issued)}</output></p>
      </form>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Да издам ли фактура 0000000417 на Климатех ООД?"
        description="След издаването номерът не може да се използва повторно."
        actionLabel="${T.action}"
        onConfirm={() => new Promise((done) => setTimeout(() => { setIssued((n) => n + 1); done(undefined); }, 500))}
      />
    </main>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><Harness /></StrictMode>);
`;

// ---------------------------------------------------------------------------------------------------------------

async function loadPlaywright() {
  for (const name of ['playwright', '@playwright/test']) {
    try {
      const mod = await import(name);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch (e) {
      if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    }
  }
  assert.fail('Playwright is not installed');
}

// ADR-001 §16: "axe ... в Playwright; CI спира при нарушение serious или critical".
async function axeViolations(page) {
  const mod = await import('@axe-core/playwright');
  const AxeBuilder = mod.default ?? mod.AxeBuilder;
  return (await new AxeBuilder({ page }).analyze()).violations;
}

const seriousOrCritical = (violations) =>
  violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);

async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

describe('INV-111 in a browser: DateInput, ConfirmDialog, Combobox and the keyboard', () => {
  let browser;
  let preview;
  let base;
  let harnessDir;
  let outDir;
  let out = '';

  before(async () => {
    harnessDir = join(webDir, `.e2e-inv111-${process.pid}`);
    mkdirSync(harnessDir, { recursive: true });
    writeFileSync(join(harnessDir, 'index.html'), HARNESS_HTML);
    writeFileSync(join(harnessDir, 'harness.css'), HARNESS_CSS);
    writeFileSync(join(harnessDir, 'main.tsx'), HARNESS_TSX);
    outDir = mkdtempSync(join(tmpdir(), 'invoicely-inv111-web-'));
    try {
      execFileSync('pnpm', ['exec', 'vite', 'build', harnessDir, '--config', join(webDir, 'vite.config.ts'), '--outDir', outDir, '--emptyOutDir'], {
        cwd: webDir,
        env: { ...process.env, VITE_API_URL: 'https://invoicely-api-probe111.example.bg' },
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 300_000,
      });
    } catch (e) {
      assert.fail(`the page with the parts does not build (are they exported from shared/components?):\n${String(e.stderr ?? e).slice(-3000)}`);
    }
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    preview = spawn('pnpm', ['exec', 'vite', 'preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: webDir,
      detached: true,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    preview.stdout.on('data', (d) => (out += d));
    preview.stderr.on('data', (d) => (out += d));
    const deadline = Date.now() + 60_000;
    let up = false;
    while (Date.now() < deadline && preview.exitCode === null && !up) {
      try {
        up = (await fetch(`${base}/`)).ok;
      } catch {
        await sleep(300);
      }
    }
    assert.ok(up, `vite preview did not serve the page on ${base}; it printed:\n${out.slice(-3000)}`);
    browser = await (await loadPlaywright()).launch();
  }, { timeout: 400_000 });

  after(async () => {
    await browser?.close();
    if (preview) {
      try {
        process.kill(-preview.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
    if (outDir) rmSync(outDir, { recursive: true, force: true });
    if (harnessDir) rmSync(harnessDir, { recursive: true, force: true });
  });

  async function open(timezoneId = 'Europe/Sofia') {
    const context = await browser.newContext({ locale: 'bg-BG', timezoneId, viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/`);
    try {
      await page.getByText(T.issue).waitFor({ state: 'visible', timeout: WAIT });
    } catch {
      assert.fail(`the page with the parts did not render: ${errors.join('; ')}`);
    }
    return { context, page };
  }

  const calendarButton = (page) => page.getByTestId('date-field').getByRole('button').first();
  const calendar = (page) => page.locator('[role="grid"]:visible, [role="dialog"]:visible').first();

  async function day(page, n) {
    const re = new RegExp(`^\\s*${n}\\s*$`);
    const buttons = page.locator('button:visible').filter({ hasText: re });
    if ((await buttons.count()) > 0) return buttons.first();
    return page.locator('[role="gridcell"]:visible').filter({ hasText: re }).first();
  }

  const dialog = (page) => page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').first();
  const focusInDialog = (page) =>
    page.evaluate(() => document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') !== null);

  // ADR-001 §16 "Фокусът се вижда": the focused element (or its field wrapper) looks different from the same element
  // without focus, and matches :focus-visible.
  async function focusIsVisible(page) {
    const look = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const sig = (n) => {
          const cs = getComputedStyle(n);
          return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
        };
        const chain = [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean);
        return {
          sig: chain.map(sig).join(' / '),
          visible: el.matches(':focus-visible'),
          what: `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''} #${el.id}`,
        };
      });
    await sleep(250); // the transitions of the theme
    const focused = await look();
    if (focused === null) return { ok: false, what: 'the focus is on <body>' };
    const handle = await page.evaluateHandle(() => document.activeElement);
    await handle.evaluate((el) => el.blur());
    await sleep(250);
    const unfocusedSig = await handle.evaluate((el) => {
      const sig = (n) => {
        const cs = getComputedStyle(n);
        return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow, cs.borderTopColor, cs.backgroundColor].join('|');
      };
      return [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean).map(sig).join(' / ');
    });
    await handle.evaluate((el) => el.focus());
    await sleep(100);
    return { ok: focused.visible && focused.sig !== unfocusedSig, what: focused.what };
  }

  async function tabTo(page, isTarget, max = 40) {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(isTarget)) return true;
    }
    return false;
  }

  for (const timezoneId of ['Europe/Sofia', 'America/Los_Angeles']) {
    test(`К7 (${timezoneId}): 31.10.2026 and 25.10.2026 picked from the calendar give "2026-10-31" and "2026-10-25"`, { timeout: 120_000 }, async () => {
      const { context, page } = await open(timezoneId);
      try {
        const value = page.getByTestId('date-value');
        await calendarButton(page).click();
        await (await day(page, 31)).click();
        assert.equal((await value.textContent())?.trim(), '2026-10-31'); // К7: стойността и в двете е "2026-10-31"

        await calendarButton(page).click();
        await (await day(page, 25)).click();
        assert.equal((await value.textContent())?.trim(), '2026-10-25'); // К7: същото за 25.10.2026
      } finally {
        await context.close();
      }
    });
  }

  test('К10: in a browser, Tab does not leave the open ConfirmDialog, Esc closes it without the action and gives the focus back; a double click issues once', { timeout: 120_000 }, async () => {
    const { context, page } = await open();
    try {
      const issued = page.getByTestId('issued');
      const reached = await tabTo(page, () => document.activeElement?.textContent?.trim() === 'Издай фактура 0000000417');
      assert.ok(reached, `Tab did not reach "${T.issue}"`);
      await page.keyboard.press('Enter');
      await dialog(page).waitFor({ state: 'visible', timeout: WAIT });

      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        assert.equal(await focusInDialog(page), true, `after Tab ${i + 1} the focus is outside the dialog`); // К10: Tab не излиза от него
      }
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Shift+Tab');
        assert.equal(await focusInDialog(page), true, `after Shift+Tab ${i + 1} the focus is outside the dialog`); // К10
      }

      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'hidden', timeout: WAIT }); // К10: Esc го затваря
      await sleep(700);
      assert.equal((await issued.textContent())?.trim(), '0'); // К10: без действие
      const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
      assert.equal(focused, T.issue); // К10: фокусът се връща на бутона, който го е отворил

      await page.keyboard.press('Enter');
      await dialog(page).waitFor({ state: 'visible', timeout: WAIT });
      await dialog(page).getByRole('button', { name: T.action, exact: true }).dblclick();
      await sleep(1500);
      assert.equal((await issued.textContent())?.trim(), '1'); // К10: двоен клик ... вика действието веднъж
    } finally {
      await context.close();
    }
  });

  test('К11: in a browser, typing "кли", arrow down and Enter choose "Климатех ООД"', { timeout: 120_000 }, async () => {
    const { context, page } = await open();
    try {
      const box = page.getByRole('combobox');
      await box.focus();
      await page.keyboard.type('кли');
      await page.getByRole('option').first().waitFor({ state: 'visible', timeout: WAIT }); // К11: виждам предложенията
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await sleep(300);
      const shown = await page.evaluate(() => document.body.innerText);
      assert.match(shown.concat(await box.inputValue()), /Климатех ООД/); // К11: стрелка надолу и Enter избират първото
    } finally {
      await context.close();
    }
  });

  test('К12: with the keyboard only, the focus is visible on every part, in the calendar, the combobox and the dialog', { timeout: 300_000 }, async () => {
    const { context, page } = await open();
    try {
      const problems = [];
      const check = async (where) => {
        const r = await focusIsVisible(page);
        if (!r.ok) problems.push(`${where}: no visible focus on ${r.what}`);
      };

      // The errors of the API first (К9 through the keyboard), so the walk also passes the links of the summary.
      assert.ok(await tabTo(page, () => document.activeElement?.textContent?.trim() === 'Провери'), `Tab did not reach "${T.check}"`);
      await page.keyboard.press('Enter');
      await page.getByText(T.summaryOne).waitFor({ state: 'visible', timeout: WAIT }); // К9
      await sleep(500); // applyApiErrors focuses the field (react-hook-form's setFocus runs in a timeout)

      // The walk from the link of the summary, the first stop of the form, to "Издай фактура": every stop shows the focus.
      const link = page.getByRole('link').first();
      await link.focus();
      await link.evaluate((el) => el.setAttribute('data-e2e-focused', '1'));
      await check('the link of the error summary');
      let last = '';
      for (let i = 0; i < 40 && last !== T.issue; i++) {
        await page.keyboard.press('Tab');
        last = await page.evaluate(() => {
          const el = document.activeElement;
          el?.setAttribute('data-e2e-focused', '1');
          return el?.textContent?.trim() ?? '';
        });
        await check(`Tab ${i + 1}`);
      }
      assert.equal(last, T.issue, `Tab did not reach "${T.issue}"`);
      const seen = async (locator) => (await locator.first().getAttribute('data-e2e-focused')) === '1';
      for (const label of [T.amount, T.quantity, T.issueDate, T.counterparty]) {
        assert.ok(await seen(page.getByLabel(label, { exact: true })), `Tab did not reach the field "${label}"`); // К12: всички части
      }
      assert.ok(await seen(calendarButton(page)), 'Tab did not reach the button of the calendar');

      // The calendar with the keyboard: Enter opens it, the focus is visible inside, Esc closes it.
      await calendarButton(page).focus();
      await page.keyboard.press('Enter');
      await calendar(page).waitFor({ state: 'visible', timeout: WAIT });
      for (let i = 0; i < 4; i++) {
        await check(`calendar, step ${i}`);
        await page.keyboard.press(i % 2 === 0 ? 'Tab' : 'ArrowRight');
      }
      const violationsCalendar = seriousOrCritical(await axeViolations(page));
      await page.keyboard.press('Escape');
      await calendar(page).waitFor({ state: 'hidden', timeout: WAIT });
      assert.notEqual(await page.evaluate(() => document.activeElement === document.body), true, 'the focus is lost after the calendar closes');

      // The combobox with the keyboard.
      await page.getByRole('combobox').focus();
      await page.keyboard.type('кли');
      await page.getByRole('option').first().waitFor({ state: 'visible', timeout: WAIT });
      await page.keyboard.press('ArrowDown');
      const highlighted = await page.evaluate(() => {
        const el = document.activeElement;
        if (el?.getAttribute('role') === 'option') return true;
        const id = el?.getAttribute('aria-activedescendant');
        return Boolean(id && document.getElementById(id)?.getAttribute('role') === 'option');
      });
      assert.ok(highlighted, 'arrow down shows no active suggestion (aria-activedescendant or focus on the option)'); // К12, К11
      const violationsCombobox = seriousOrCritical(await axeViolations(page));
      await page.keyboard.press('Escape');

      // The dialog with the keyboard.
      await page.getByText(T.issue, { exact: true }).focus();
      await page.keyboard.press('Enter');
      await dialog(page).waitFor({ state: 'visible', timeout: WAIT });
      for (let i = 0; i < 3; i++) {
        await check(`dialog, Tab ${i}`);
        await page.keyboard.press('Tab');
      }
      const violationsDialog = seriousOrCritical(await axeViolations(page));
      await page.keyboard.press('Escape');
      await dialog(page).waitFor({ state: 'hidden', timeout: WAIT });

      const violationsForm = seriousOrCritical(await axeViolations(page));

      assert.deepEqual(problems, []); // К12: фокусът се вижда навсякъде
      // К12: axe няма нарушения „serious“ или „critical“
      assert.deepEqual({ form: violationsForm, calendar: violationsCalendar, combobox: violationsCombobox, dialog: violationsDialog }, { form: [], calendar: [], combobox: [], dialog: [] });
    } finally {
      await context.close();
    }
  });
});
