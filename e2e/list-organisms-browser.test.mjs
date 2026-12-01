// INV-109: the common parts of the lists in a real browser (Playwright, ADR-001 §15, §16), over their stories in the
// built Storybook: К6 (a table of 250 rows is virtual and asks for the next page once at its end), К8 (the real Enter
// on a row) and К12 (the table and the panel that slides in from the right with the keyboard only: the focus shows
// everywhere, Tab stays in the open panel, axe with the contrast finds nothing "serious" or "critical", and at 375 px
// the page does not scroll sideways). The unit tests are in apps/web/src/shared/components/data-table.test.tsx and
// company-nav.test.tsx; the menu of a company in the app is in e2e/scenarios/inv109-menyu.spec.ts.
//
// Contract this test assumes (the stories are the examples of the task, so the test opens them by name):
// - "shared/components/DataTable": `Rows` (a few rows with the row „Общо“; opening a row sets location.hash to
//   "#open-<id of the row>"), `Empty`, `Loading`, `Failed` and `Long` (250 rows, more pages on the server: the story
//   counts the calls of onLoadMore in the attribute `data-load-more` of its root and adds no rows);
// - "shared/ui/Sheet": `Right`, a button „Отвори панела“ that opens the panel „Още“ with links.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, window */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  buildStorybook, focusIsVisible, hash, keyboardAndAxeProblems, pageScrollsSideways, removeStorybookBuild, serveStorybook, storyId,
} from './support/storybook.mjs';

const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 }; // К12

const TABLE = 'shared/components/DataTable';
const SHEET = 'shared/ui/Sheet';
const STORIES = {
  [TABLE]: ['Rows', 'Empty', 'Loading', 'Failed', 'Long'],
  [SHEET]: ['Right'],
};

const rowsInDom = (page) => page.evaluate(() => document.querySelectorAll('#storybook-root tbody tr').length);
const loadMoreCalls = (page) =>
  page.evaluate(() => Number(document.querySelector('#storybook-root [data-load-more]')?.getAttribute('data-load-more') ?? 'NaN'));

describe('INV-109: the common parts of the lists, in the built Storybook', () => {
  let outDir;
  let storybook;
  const open = (title, name, viewport = WIDE) => storybook.openStory(storyId(title, name), viewport);

  before(async () => {
    let build;
    ({ outDir, build } = buildStorybook('invoicely-inv109-storybook-'));
    assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    storybook = await serveStorybook(outDir);
  }, { timeout: 500_000 });

  after(async () => {
    if (storybook) await storybook.close();
    else if (outDir) removeStorybookBuild(outDir);
  });

  test('the stories of DataTable and Sheet are there', () => {
    const ids = new Set(storybook.stories().map((e) => e.id));
    const missing = Object.entries(STORIES).flatMap(([title, names]) => names.map((name) => storyId(title, name)).filter((id) => !ids.has(id)));
    assert.deepEqual(missing, [], 'stories missing from Storybook');
  });

  test('К6: with 250 rows only the visible ones and a few around them are in the DOM (under 60)', async () => {
    const page = await open(TABLE, 'Long');
    try {
      const inDom = await rowsInDom(page);
      assert.ok(inDom > 0 && inDom < 60, `${inDom} rows of 250 are in the DOM (К6: under 60)`);
      assert.equal(await loadMoreCalls(page), 0, 'onLoadMore was called before the end was near (К6)');
    } finally {
      await page.close();
    }
  });

  test('К6: scrolling to the end calls onLoadMore once; the rows in the DOM stay under 60', async () => {
    const page = await open(TABLE, 'Long');
    try {
      for (let i = 0; i < 40 && (await loadMoreCalls(page)) === 0; i += 1) {
        await page.mouse.wheel(0, 2000);
        await sleep(50);
      }
      assert.equal(await loadMoreCalls(page), 1, 'onLoadMore was not called at the end (К6)');
      // At the end, and a little up and down again: still once, while the next page has not come.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await sleep(200);
      await page.mouse.wheel(0, -600);
      await sleep(100);
      await page.mouse.wheel(0, 2000);
      await sleep(300);
      assert.equal(await loadMoreCalls(page), 1, 'onLoadMore was called more than once (К6: "веднъж")');
      const inDom = await rowsInDom(page);
      assert.ok(inDom < 60, `${inDom} rows in the DOM at the end (К6: under 60)`);
      const last = await page.evaluate(() => document.querySelector('#storybook-root tbody tr:last-of-type')?.textContent ?? '');
      assert.match(last, /250/, 'the last row of the 250 is not drawn at the end');
    } finally {
      await page.close();
    }
  });

  test('К8: Tab to a row and the real Enter opens it, as a click does', async () => {
    const page = await open(TABLE, 'Rows');
    try {
      const firstRow = page.locator('#storybook-root tbody tr').first();
      const id = await firstRow.getAttribute('data-row-id');
      await page.keyboard.press('Tab');
      for (let i = 0; i < 5 && !(await firstRow.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab');
      assert.ok(await firstRow.evaluate((el) => el === document.activeElement), 'Tab does not reach the first row (К8)');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `the focus does not show on the row (К12): ${focus.what}`);
      await page.keyboard.press('Enter');
      assert.equal(await hash(page), `#open-${id}`, 'Enter on the row did not open it (К8)');
      await page.evaluate(() => {
        window.location.hash = '';
      });
      await page.locator('#storybook-root tbody tr').nth(1).click();
      assert.match(await hash(page), /^#open-/, 'a click on the row did not open it (К8)');
    } finally {
      await page.close();
    }
  });

  test('К12: every story of DataTable with the keyboard only, the focus visible, and axe with the contrast', async () => {
    const problems = [];
    for (const name of STORIES[TABLE]) {
      const page = await open(TABLE, name);
      try {
        if (name === 'Loading') await sleep(300); // К4: the skeleton comes after 200 ms
        problems.push(...(await keyboardAndAxeProblems(page, `${TABLE}:${name}`)));
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(problems, []);
  });

  test('К12: at 375 px the table does not make the page scroll sideways', async () => {
    for (const name of ['Rows', 'Long']) {
      const page = await open(TABLE, name, PHONE);
      try {
        assert.equal(await pageScrollsSideways(page), false, `${name} at 375 px scrolls the page sideways (К12)`);
      } finally {
        await page.close();
      }
    }
  });

  test('К12, К16: the panel opens from the right with the keyboard, Tab stays in it, Esc closes it and the focus goes back', async () => {
    for (const viewport of [WIDE, PHONE]) {
      const page = await open(SHEET, 'Right', viewport);
      try {
        const trigger = page.getByRole('button', { name: 'Отвори панела' });
        await trigger.focus();
        await page.keyboard.press('Enter');
        const panel = page.getByRole('dialog', { name: 'Още' });
        await panel.waitFor();
        await sleep(400); // the slide in
        const box = await panel.boundingBox();
        assert.ok(box !== null && Math.abs(box.x + box.width - viewport.width) <= 1, 'the panel is not at the right edge (К14)');
        assert.ok(box.width < viewport.width, 'the panel takes the whole width; there is nowhere to click outside it');
        const stops = await panel.evaluate((el) => el.querySelectorAll('a[href], button:not([disabled])').length);
        for (let i = 0; i < stops + 2; i += 1) {
          await page.keyboard.press('Tab');
          assert.ok(await panel.evaluate((el) => el.contains(document.activeElement)), 'Tab left the open panel (К16)');
          const focus = await focusIsVisible(page);
          assert.ok(focus.ok, `no visible focus in the panel on ${focus.what} (К12)`);
        }
        assert.equal(await pageScrollsSideways(page), false, 'the open panel makes the page scroll sideways (К12)');
        const { AxeBuilder } = await import('@axe-core/playwright');
        const { violations } = await new AxeBuilder({ page }).analyze();
        const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`);
        assert.deepEqual(bad, [], 'axe in the open panel (К12)');
        await page.keyboard.press('Escape');
        await panel.waitFor({ state: 'detached' });
        assert.ok(await trigger.evaluate((el) => el === document.activeElement), 'the focus did not go back after Esc (К16)');
      } finally {
        await page.close();
      }
    }
  });
});
