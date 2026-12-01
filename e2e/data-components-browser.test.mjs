// INV-214: the shared parts for data (KpiTile, ListRow, KeyValueList, SectionLabel) in a real browser (Playwright,
// ADR-001 §16), over their stories in the built Storybook: the colours, the sizes and the places on the screen, the real
// Tab, Enter and Space, the visible focus, the widths of 375, 767 and 768 px, and axe with the contrast. The unit tests
// next to each component (apps/web/src/shared/ui/*.test.tsx) check the same criteria in jsdom where it can; К13 is
// e2e/data-components-rules.test.mjs.
//
// The look is compared with the values of the prototype, not with theme.css, so a change of the theme cannot pass
// unseen: invoicely-knowledge, prototype/html/invoicly-prototype.html, lines 10–24 (--surface #ffffff, --surface-2
// #f4f5f8, --ink #16171b, --muted #666b77, --accent-text #b04617, --hot-ink #ffffff) and lines 161–176 (`.kpi`: radius
// 22px, at least 136px high; `.kpi .big`: 30–42px); reports/prototype-design-diff.md 6.6, item 1 (the hot gradient
// #c4511a → #b04617, darker than the prototype's for the contrast of the white text).
//
// Contract this test assumes (the stories are the examples of К12, so the test opens them by name):
// - the titles are "shared/ui/<Name>" and the stories are the ones in STORIES below;
// - KpiTile/Plain shows the tile „Спешно“ · „4“ · „от 300 фирми“ and the same tile without the line;
//   KpiTile/AsButton one tile that flips `pressed` on its action; KpiTile/Pressed a chosen ordinary tile and a chosen
//   hot one; KpiTile/ThreeInRow and KpiTile/Narrow the three tiles of A1-tablo.png in KpiTiles;
// - ListRow/WithChipAndButton has the chip „НАП“ and the button „Отвори“ on the right; ListRow/WholeRowLink is one link
//   to "#vat-2026-11"; ListRow/WholeRowButton is one button; ListRow/WithLinksInside has the links „Фирма А ЕООД“,
//   „Фирма Б ООД“ and the button „Отвори“; ListRow/LongText has a title and a line longer than the row;
// - KeyValueList/ThreePairs shows „Фирма“, „Адрес“, „ДДС“; KeyValueList/MissingValue a pair without a value;
// - SectionLabel/Plain shows „По-късно“ and SectionLabel/Accent „днес · пн 30.11“.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle, window */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AxeBuilder } from '@axe-core/playwright';
import { buildStorybook, removeStorybookBuild, serveStorybook } from './support/storybook.mjs';

const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 }; // К4, К7, К9

// The prototype (see the head of the file).
const SURFACE = 'rgb(255, 255, 255)';
const SURFACE_2 = 'rgb(244, 245, 248)';
const INK = 'rgb(22, 23, 27)';
const MUTED = 'rgb(102, 107, 119)';
const ACCENT_TEXT = 'rgb(176, 70, 23)';
const WHITE = 'rgb(255, 255, 255)';
const HOT = ['rgb(196, 81, 26)', 'rgb(176, 70, 23)'];

// К12: "в група „shared/ui“ има история за всеки вариант".
const STORIES = {
  'shared/ui/KpiTile': ['Plain', 'Hot', 'AsButton', 'Pressed', 'ThreeInRow', 'Narrow'],
  'shared/ui/ListRow': ['TextOnly', 'WithChipAndButton', 'WholeRowLink', 'WholeRowButton', 'WithLinksInside', 'LongText'],
  'shared/ui/KeyValueList': ['ThreePairs', 'MissingValue', 'Narrow'],
  'shared/ui/SectionLabel': ['Plain', 'Accent'],
};
const NARROW = new Set(['shared/ui/KpiTile:Narrow', 'shared/ui/KeyValueList:Narrow']);

// The id Storybook gives the export `name` of the file with the title `title` (as in e2e/shell-components-browser.test.mjs).
const sanitize = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const storyId = (title, name) => `${sanitize(title)}--${sanitize(name.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))}`;

// ADR-001 §16 "Фокусът се вижда": the focused element matches :focus-visible and looks different from itself without
// the focus (its outline or its box-shadow, where the ring of the theme is drawn).
async function focusIsVisible(page) {
  const look = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      return {
        sig: [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow].join('|'),
        visible: el.matches(':focus-visible'),
        what: `<${el.tagName.toLowerCase()}> ${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`,
      };
    });
  const focused = await look();
  if (focused === null) return { ok: false, what: 'the focus is on <body>' };
  const handle = await page.evaluateHandle(() => document.activeElement);
  await handle.evaluate((el) => el.blur());
  const unfocused = await handle.evaluate((el) => {
    const cs = getComputedStyle(el);
    return [cs.outlineStyle, cs.outlineWidth, cs.outlineColor, cs.boxShadow].join('|');
  });
  await handle.evaluate((el) => el.focus());
  return { ok: focused.visible && focused.sig !== unfocused, what: focused.what };
}

const active = (page) => page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim() ?? '' }));
const box = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});
const style = (locator, prop) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const px = async (locator, prop) => Number.parseFloat(await style(locator, prop));
const pageScrollsSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const hash = (page) => page.evaluate(() => window.location.hash);
const near = (a, b, d = 1) => Math.abs(a - b) <= d;

// WCAG 2.1, "contrast ratio" and "relative luminance", of two "rgb(r, g, b)".
function contrast(a, b) {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('INV-214: the shared parts for data, in the built Storybook', () => {
  let outDir;
  let storybook;
  const open = (title, name, viewport = WIDE) => storybook.openStory(storyId(title, name), viewport);

  before(async () => {
    let build;
    ({ outDir, build } = buildStorybook('invoicely-inv214-storybook-'));
    assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    storybook = await serveStorybook(outDir);
  }, { timeout: 500_000 });

  after(async () => {
    if (storybook) await storybook.close();
    else if (outDir) removeStorybookBuild(outDir);
  });

  test('К12: the group "shared/ui" has a story for every variant of the four parts', () => {
    const ids = new Set(storybook.stories().map((e) => e.id));
    const missing = Object.entries(STORIES).flatMap(([title, names]) =>
      names.map((name) => storyId(title, name)).filter((id) => !ids.has(id)),
    );
    assert.deepEqual(missing, [], 'stories missing from Storybook (К12)');
  });

  test('К1: a white tile with round corners, the small muted label, the big number in even digits, the small muted line', async () => {
    const page = await open('shared/ui/KpiTile', 'Plain');
    try {
      const tiles = page.locator('#storybook-root [data-slot="kpi-tile"]');
      assert.equal(await tiles.count(), 2, 'the story Plain does not show the tile with and without the line (К1)');
      const tile = tiles.first();
      assert.equal(await style(tile, 'background-color'), SURFACE, 'the tile is not white (К1)');
      assert.ok(near(await px(tile, 'border-top-left-radius'), 22), 'the corners are not the 22 px of a card (К1)');
      assert.ok((await tile.evaluate((el) => el.offsetHeight)) >= 136, 'the tile is lower than the 136 px of the prototype (К1)');
      const label = tile.getByText('Спешно', { exact: true });
      const value = tile.getByText('4', { exact: true });
      const line = tile.getByText('от 300 фирми', { exact: true });
      const [l, v, s] = await Promise.all([box(label), box(value), box(line)]);
      assert.ok(l.bottom <= v.top && v.bottom <= s.top, 'not the label, the number and the line from top to bottom (К1)');
      const sizes = { label: await px(label, 'font-size'), value: await px(value, 'font-size'), line: await px(line, 'font-size') };
      assert.ok(sizes.value >= 30 && sizes.value <= 42, `the number is not 30–42 px: ${sizes.value} (К1)`);
      assert.ok(sizes.label <= 14 && sizes.line <= 14, `the label and the line are not small: ${JSON.stringify(sizes)} (К1)`);
      assert.match(await style(value, 'font-variant-numeric'), /tabular-nums/, 'the digits of the number are not of one width (К1)');
      assert.equal(await style(label, 'color'), MUTED, 'the label is not muted (К1)');
      assert.equal(await style(line, 'color'), MUTED, 'the line is not muted (К1)');
      assert.notEqual(await style(value, 'color'), MUTED, 'the number is muted (К1)');

      const bare = tiles.nth(1);
      assert.deepEqual(
        await bare.evaluate((el) => [...el.children].map((c) => c.textContent)),
        ['Спешно', '4'],
        'without the line the tile shows more than the label and the number (К1)',
      );
    } finally {
      await page.close();
    }
  });

  test('К2: the hot tile is the orange gradient, its label, number and line are white, at least 4.5:1 on both ends', async () => {
    const page = await open('shared/ui/KpiTile', 'Hot');
    try {
      const tile = page.locator('#storybook-root [data-slot="kpi-tile"]').first();
      const image = await style(tile, 'background-image');
      assert.match(image, /^linear-gradient\(/, `the hot tile is not a gradient: ${image} (К2)`);
      const from = image.indexOf(HOT[0]);
      const to = image.indexOf(HOT[1]);
      assert.ok(from > 0 && to > from, `the hot tile does not go from ${HOT[0]} to ${HOT[1]}: ${image} (К2)`);
      const colours = await tile.evaluate((el) => [...el.children].map((c) => getComputedStyle(c).color));
      assert.equal(colours.length, 3, 'the story Hot does not show the label, the number and the line (К2)');
      assert.deepEqual(colours, [WHITE, WHITE, WHITE], 'the label, the number and the line are not white (К2)');
      for (const end of HOT) assert.ok(contrast(WHITE, end) >= 4.5, `white on ${end} is ${contrast(WHITE, end).toFixed(2)}:1 (К2)`);
    } finally {
      await page.close();
    }
  });

  test('К3: with an action the tile is one button: Tab reaches it, the focus shows, Enter and Space call the action', async () => {
    const page = await open('shared/ui/KpiTile', 'AsButton');
    try {
      assert.equal(await page.locator('#storybook-root button').count(), 1, 'the tile is not one button (К3)');
      await page.keyboard.press('Tab');
      const reached = await active(page);
      assert.equal(reached.tag, 'BUTTON', 'Tab does not reach the tile (К3)');
      assert.match(reached.text, /^Чакат мен/, 'Tab does not reach the tile (К3)');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `no visible focus on ${focus.what} (К3)`);
      const tile = page.locator('#storybook-root button');
      assert.equal(await tile.getAttribute('aria-pressed'), 'false', 'the tile not chosen has no aria-pressed="false" (К3)');
      await page.keyboard.press('Enter');
      assert.equal(await tile.getAttribute('aria-pressed'), 'true', 'Enter does not call the action of the tile (К3)');
      await page.keyboard.press('Space');
      assert.equal(await tile.getAttribute('aria-pressed'), 'false', 'Space does not call the action of the tile (К3)');
    } finally {
      await page.close();
    }
  });

  test('К3: a chosen tile has the 2 px outline and aria-pressed="true": black on the white tile, white on the hot one', async () => {
    const page = await open('shared/ui/KpiTile', 'Pressed');
    try {
      const chosen = page.locator('#storybook-root button[aria-pressed="true"]');
      assert.equal(await chosen.count(), 2, 'the story Pressed does not show a chosen white tile and a chosen hot one (К3)');
      // The outline is drawn inside the tile as an inset shadow of 2 px (the prototype's `inset 0 0 0 2px var(--ink)`).
      // The browser may give its colour in another space (oklab for a colour of Tailwind's color-mix), so a canvas turns
      // it into rgb.
      const looks = await chosen.evaluateAll((els) =>
        els.map((el) => {
          const shadow = getComputedStyle(el).boxShadow;
          const [, colour, size] = /^(.*?) 0px 0px 0px (\d+(?:\.\d+)?px) inset/.exec(shadow) ?? [];
          const ctx = document.createElement('canvas').getContext('2d');
          ctx.fillStyle = colour ?? 'transparent';
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          return { shadow, size, outline: `rgb(${r}, ${g}, ${b})`, opaque: a === 255, bg: getComputedStyle(el).backgroundColor };
        }),
      );
      const [plain, hot] = looks;
      assert.equal(plain.bg, SURFACE);
      assert.ok(plain.size === '2px' && plain.opaque, `the chosen tile has no 2 px outline: ${plain.shadow} (К3)`);
      assert.equal(plain.outline, INK, `the outline of the chosen tile is not black: ${plain.shadow} (К3)`);
      assert.ok(hot.size === '2px' && hot.opaque, `the chosen hot tile has no 2 px outline: ${hot.shadow} (К3)`);
      assert.equal(hot.outline, WHITE, `the outline of the chosen hot tile is not white: ${hot.shadow} (К3)`);
    } finally {
      await page.close();
    }
  });

  test('К3: without an action the tile is not a button and Tab does not reach it', async () => {
    const page = await open('shared/ui/KpiTile', 'Plain');
    try {
      assert.equal(await page.locator('#storybook-root button, #storybook-root [tabindex]').count(), 0, 'a tile without an action is a button (К3)');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'Tab reaches a tile without an action (К3)');
    } finally {
      await page.close();
    }
  });

  test('К4: three tiles side by side are of one height and one width; under 768 px they stand one under another', async () => {
    const wide = await open('shared/ui/KpiTile', 'ThreeInRow');
    try {
      const tiles = await wide.locator('#storybook-root [data-slot="kpi-tile"]').evaluateAll((els) =>
        els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width, height: r.height }; }),
      );
      assert.equal(tiles.length, 3, 'the story ThreeInRow does not show three tiles (К4)');
      assert.ok(tiles.every((t) => near(t.top, tiles[0].top, 0.5)), 'the three tiles are not in one row (К4)');
      assert.ok(tiles.every((t) => near(t.width, tiles[0].width, 0.5)), `the tiles are not of one width: ${JSON.stringify(tiles)} (К4)`);
      assert.ok(tiles.every((t) => near(t.height, tiles[0].height, 0.5)), `the tiles are not of one height: ${JSON.stringify(tiles)} (К4)`);
      assert.ok(tiles[0].left < tiles[1].left && tiles[1].left < tiles[2].left);
    } finally {
      await wide.close();
    }
    for (const [name, viewport] of [['Narrow', PHONE], ['ThreeInRow', { width: 767, height: 800 }]]) {
      const page = await open('shared/ui/KpiTile', name, viewport);
      try {
        const tiles = await page.locator('#storybook-root [data-slot="kpi-tile"]').evaluateAll((els) =>
          els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left }; }),
        );
        assert.equal(tiles.length, 3);
        for (let i = 1; i < tiles.length; i += 1) {
          assert.ok(tiles[i].top >= tiles[i - 1].bottom, `at ${viewport.width} px the tiles are not one under another (К4)`);
          assert.ok(near(tiles[i].left, tiles[0].left, 0.5), `at ${viewport.width} px the tiles are not in one column (К4)`);
        }
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways at ${viewport.width} px (К4)`);
      } finally {
        await page.close();
      }
    }
    const at768 = await open('shared/ui/KpiTile', 'Narrow', { width: 768, height: 800 });
    try {
      const tops = await at768.locator('#storybook-root [data-slot="kpi-tile"]').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
      assert.ok(tops.every((t) => near(t, tops[0], 0.5)), 'at 768 px the tiles are not side by side (К4)');
    } finally {
      await at768.close();
    }
  });

  test('К5: a grey row with round corners, the title bold, the line muted; the chip and the button on the right, centred in height', async () => {
    const page = await open('shared/ui/ListRow', 'WithChipAndButton');
    try {
      const row = page.locator('#storybook-root [data-slot="list-row"]').first();
      assert.equal(await style(row, 'background-color'), SURFACE_2, 'the row is not grey (К5)');
      assert.ok(near(await px(row, 'border-top-left-radius'), 14), 'the corners of the row are not the 14 px of the prototype (К5)');
      const title = row.getByText('ДДС за 11.2026', { exact: true });
      const line = row.getByText('12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.', { exact: true });
      assert.ok((await px(title, 'font-weight')) >= 600, 'the title is not bold (К5)');
      assert.equal(await style(line, 'color'), MUTED, 'the line is not muted (К5)');
      assert.notEqual(await style(title, 'color'), MUTED, 'the title is muted (К5)');
      const [r, t, l, chip, button] = await Promise.all([
        box(row), box(title), box(line), box(row.getByText('НАП', { exact: true })), box(row.getByRole('button', { name: 'Отвори' })),
      ]);
      assert.ok(l.top >= t.bottom, 'the line is not under the title (К5)');
      const padRight = await px(row, 'padding-right');
      assert.ok(near(button.right, r.right - padRight), `the button is not on the right edge of the row (К5): ${JSON.stringify({ r, button })}`);
      assert.ok(chip.right <= button.left && chip.left > Math.max(t.right, l.right), 'the chip is not on the right, before the button (К5)');
      const middle = r.top + r.height / 2;
      for (const [what, b] of [['chip', chip], ['button', button]]) {
        assert.ok(near(b.top + b.height / 2, middle, 1.5), `the ${what} is not centred in the height of the row (К5)`);
      }
    } finally {
      await page.close();
    }
  });

  test('К6: with an address the whole row is one link: one Tab stop, the focus shows, an arrow on the right, Enter opens it', async () => {
    const page = await open('shared/ui/ListRow', 'WholeRowLink');
    try {
      const links = page.locator('#storybook-root a');
      assert.equal(await links.count(), 1, 'the row is not one link (К6)');
      assert.equal(await page.locator('#storybook-root button').count(), 0);
      const link = links.first();
      assert.equal(await link.getAttribute('data-slot'), 'list-row', 'the link is not the row itself (К6)');
      await page.keyboard.press('Tab');
      const reached = await active(page);
      assert.equal(reached.tag, 'A', 'Tab does not reach the row (К6)');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `no visible focus on ${focus.what} (К6)`);
      const [row, chip, arrow] = await Promise.all([box(link), box(link.getByText('НАП', { exact: true })), box(link.locator('svg'))]);
      assert.ok(arrow.left >= chip.right && arrow.right <= row.right, 'the arrow is not on the right, after the chip (К6)');
      await page.keyboard.press('Tab');
      assert.notEqual((await active(page)).tag, 'A', 'the row has a second Tab stop (К6)');
      await link.focus();
      await page.keyboard.press('Enter');
      assert.equal(await hash(page), '#vat-2026-11', 'Enter does not open the row (К6)');
    } finally {
      await page.close();
    }
  });

  test('К6: with an action the whole row is one button: the focus shows, an arrow on the right, Enter and Space call it', async () => {
    const page = await open('shared/ui/ListRow', 'WholeRowButton');
    try {
      const buttons = page.locator('#storybook-root button');
      assert.equal(await buttons.count(), 1, 'the row is not one button (К6)');
      const button = buttons.first();
      assert.equal(await button.getAttribute('data-slot'), 'list-row', 'the button is not the row itself (К6)');
      assert.equal(await button.locator('svg').count(), 1, 'the row has no arrow (К6)');
      await button.evaluate((el) => {
        window.inv214Clicks = 0;
        el.addEventListener('click', () => { window.inv214Clicks += 1; });
      });
      await page.keyboard.press('Tab');
      assert.equal((await active(page)).tag, 'BUTTON', 'Tab does not reach the row (К6)');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `no visible focus on ${focus.what} (К6)`);
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      assert.equal(await page.evaluate(() => window.inv214Clicks), 2, 'Enter and Space do not call the action of the row (К6)');
    } finally {
      await page.close();
    }
  });

  test('К6: with links and a button inside, the row is not a button: Tab reaches each of them, each with a visible focus', async () => {
    const page = await open('shared/ui/ListRow', 'WithLinksInside');
    try {
      const row = page.locator('#storybook-root [data-slot="list-row"]').first();
      assert.equal(await row.evaluate((el) => el.tagName), 'DIV', 'the row with controls inside is itself a control (К6)');
      assert.equal(await row.evaluate((el) => el.tabIndex), -1, 'Tab reaches the row itself (К6)');
      const order = [];
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('Tab');
        order.push((await active(page)).text);
        const focus = await focusIsVisible(page);
        assert.ok(focus.ok, `no visible focus on ${focus.what} (К6)`);
      }
      assert.deepEqual(order, ['Фирма А ЕООД', 'Фирма Б ООД', 'Отвори'], 'Tab does not reach the links and the button of the row (К6)');
      await page.getByRole('link', { name: 'Фирма Б ООД' }).click();
      assert.equal(await hash(page), '#firm-b', 'a click on a link inside the row does not open it (К6)');
    } finally {
      await page.close();
    }
  });

  test('К7: a long title and line break onto new lines and keep the right side inside the row; at 375 px no sideways scroll', async () => {
    for (const viewport of [WIDE, PHONE]) {
      const page = await open('shared/ui/ListRow', 'LongText', viewport);
      try {
        const row = page.locator('#storybook-root [data-slot="list-row"]').first();
        const seen = await row.evaluate((el) => {
          const [text, end] = el.children;
          const [title, line] = text.children;
          const lines = (n) => Math.round(n.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(n).lineHeight));
          const r = el.getBoundingClientRect();
          const e = end.getBoundingClientRect();
          return { titleLines: lines(title), lineLines: lines(line), row: { left: r.left, right: r.right }, end: { left: e.left, right: e.right } };
        });
        assert.ok(seen.titleLines >= 2 && seen.lineLines >= 2, `at ${viewport.width} px the long texts do not break onto new lines: ${JSON.stringify(seen)} (К7)`);
        assert.ok(seen.end.right <= seen.row.right && seen.end.left >= seen.row.left, `at ${viewport.width} px the right side is pushed out of the row (К7)`);
        assert.ok(seen.row.right <= viewport.width, `at ${viewport.width} px the row is wider than the screen (К7)`);
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways at ${viewport.width} px (К7)`);
      } finally {
        await page.close();
      }
    }
  });

  test('К8: three rows: the labels muted, in one column of one width, each value next to its label', async () => {
    const page = await open('shared/ui/KeyValueList', 'ThreePairs');
    try {
      const list = page.locator('#storybook-root dl');
      assert.equal(await list.count(), 1, 'the pairs are not one <dl> (К8)');
      const pairs = await list.evaluate((dl) =>
        [...dl.querySelectorAll('dt')].map((dt) => {
          const dd = dt.nextElementSibling;
          const a = dt.getBoundingClientRect();
          const b = dd.getBoundingClientRect();
          return {
            label: dt.textContent, value: dd.tagName === 'DD' ? dd.textContent : null,
            dt: { left: a.left, right: a.right, top: a.top, width: a.width }, dd: { left: b.left, top: b.top },
            labelColour: getComputedStyle(dt).color, valueColour: getComputedStyle(dd).color,
          };
        }),
      );
      assert.deepEqual(pairs.map((p) => [p.label, p.value]), [
        ['Фирма', 'Фирма Г ЕООД'], ['Адрес', 'ул. Тестова 1, 1000 София'], ['ДДС', 'регистрирана по ЗДДС'],
      ], 'not the three pairs as <dt> and <dd> (К8)');
      for (const p of pairs) {
        assert.equal(p.labelColour, MUTED, `the label „${p.label}“ is not muted (К8)`);
        assert.notEqual(p.valueColour, MUTED, `the value of „${p.label}“ is muted (К8)`);
        assert.ok(near(p.dt.left, pairs[0].dt.left, 0.5) && near(p.dt.width, pairs[0].dt.width, 0.5), 'the labels are not one column of one width (К8)');
        assert.ok(p.dd.left >= p.dt.right && near(p.dd.top, p.dt.top, 1), `the value of „${p.label}“ is not next to its label (К8)`);
        assert.ok(near(p.dd.left, pairs[0].dd.left, 0.5), 'the values do not start in one column (К8)');
      }
      assert.ok(near(pairs[0].dt.width, 120, 0.5), `the column of the labels is not the 120 px of the prototype: ${pairs[0].dt.width} (К8)`);
    } finally {
      await page.close();
    }
  });

  test('К9: a missing value shows „—“; under 768 px each value goes under its label, from 768 px it is next to it', async () => {
    const missing = await open('shared/ui/KeyValueList', 'MissingValue');
    try {
      const values = await missing.locator('#storybook-root dd').allTextContents();
      assert.ok(values.includes('—'), `no dash in place of the missing value: ${values.join(' | ')} (К9)`);
    } finally {
      await missing.close();
    }
    for (const viewport of [PHONE, { width: 767, height: 800 }, { width: 768, height: 800 }]) {
      const page = await open('shared/ui/KeyValueList', 'Narrow', viewport);
      try {
        const pairs = await page.locator('#storybook-root dl').evaluate((dl) =>
          [...dl.querySelectorAll('dt')].map((dt) => {
            const a = dt.getBoundingClientRect();
            const b = dt.nextElementSibling.getBoundingClientRect();
            return { dtBottom: a.bottom, dtTop: a.top, ddTop: b.top, dtLeft: a.left, ddLeft: b.left };
          }),
        );
        assert.ok(pairs.length >= 3);
        const under = pairs.every((p) => p.ddTop >= p.dtBottom - 0.5 && near(p.ddLeft, p.dtLeft, 0.5));
        const beside = pairs.every((p) => near(p.ddTop, p.dtTop, 1) && p.ddLeft > p.dtLeft);
        if (viewport.width < 768) assert.ok(under, `at ${viewport.width} px a value is not under its label (К9)`);
        else assert.ok(beside, 'at 768 px a value is not next to its label (К9)');
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways at ${viewport.width} px (К9)`);
      } finally {
        await page.close();
      }
    }
  });

  test('К10: the label is small, in capitals with wide letters, muted; the accent is the orange for text; the text stays as given', async () => {
    const plain = await open('shared/ui/SectionLabel', 'Plain');
    const accent = await open('shared/ui/SectionLabel', 'Accent');
    try {
      const look = (page, text) =>
        page.getByText(text, { exact: true }).evaluate((el) => {
          const cs = getComputedStyle(el);
          return { transform: cs.textTransform, spacing: Number.parseFloat(cs.letterSpacing), size: Number.parseFloat(cs.fontSize), colour: cs.color, shown: el.innerText, text: el.textContent };
        });
      const p = await look(plain, 'По-късно');
      assert.equal(p.text, 'По-късно', 'the text of the label was changed in the code (К10)');
      assert.equal(p.transform, 'uppercase', 'the label is not in capitals (К10)');
      assert.equal(p.shown, 'ПО-КЪСНО', 'the label is not shown in capitals (К10)');
      assert.ok(p.spacing > 0, 'the letters of the label are not wide (К10)');
      assert.ok(p.size <= 13, `the label is not small: ${p.size}px (К10)`);
      assert.equal(p.colour, MUTED, 'the label is not muted (К10)');
      const a = await look(accent, 'днес · пн 30.11');
      assert.equal(a.text, 'днес · пн 30.11');
      assert.equal(a.transform, 'uppercase');
      assert.equal(a.colour, ACCENT_TEXT, 'the accent is not the orange for text (К10)');
    } finally {
      await plain.close();
      await accent.close();
    }
  });

  test('К11: in every story, with the keyboard only, the focus shows on everything that takes a click, and axe finds nothing serious or critical', async () => {
    const problems = [];
    for (const [title, names] of Object.entries(STORIES)) {
      for (const name of names) {
        const viewport = NARROW.has(`${title}:${name}`) ? PHONE : WIDE;
        const page = await open(title, name, viewport);
        try {
          const where = `${title} › ${name}`;
          const stops = await page.locator('#storybook-root').evaluate(
            (el) => el.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])').length,
          );
          for (let i = 0; i < stops; i += 1) {
            await page.keyboard.press('Tab');
            const focus = await focusIsVisible(page);
            if (!focus.ok) problems.push(`${where}: no visible focus on ${focus.what}`);
          }
          const { violations } = await new AxeBuilder({ page }).include('#storybook-root').analyze();
          for (const v of violations) {
            if (v.impact === 'serious' || v.impact === 'critical') {
              problems.push(`${where}: ${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
            }
          }
        } finally {
          await page.close();
        }
      }
    }
    assert.deepEqual(problems, []); // К11
  });
});
