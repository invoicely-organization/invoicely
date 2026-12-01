// INV-215: FilterChip, Segmented, SearchField and Popover in a real browser, over the built Storybook (Playwright,
// ADR-001 §16, §17): what jsdom cannot see. К1–К11 (the look, the geometry, the real keys and mouse), К12 (every story
// with the keyboard only) and К13 (the stories). The behaviour is tested next to the components
// (apps/web/src/shared/ui/*.test.tsx); К14 statically in e2e/filter-components-rules.test.mjs. К12 "axe няма нарушения
// „serious“ или „critical“ в нито една история" is the common test of every story: К4 of e2e/storybook.test.mjs (in
// Chromium, with the contrast) and of apps/web/src/stories.test.tsx (jsdom); a new file of stories is in both by itself.
//
// Contract this test assumes:
// - the stories have the titles "shared/ui/FilterChip", "shared/ui/Segmented", "shared/ui/SearchField",
//   "shared/ui/Popover" and the names in STORIES below (the export names of the story files, as Storybook shows them);
// - the stories keep their state as a screen would: a click on a chip or a part chooses it, the trigger opens the panel;
// - the stories „Selected“ and „Narrow Screen“ of FilterChip are the filters of Д1 („Всички“, „Приходи“, „Разходи“ …,
//   one chosen); „Open Left“ and „Open Right“ have the trigger at the left and at the right edge of the page.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle, window */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { buildStorybook, serveStorybook } from './support/storybook.mjs';

// К13: a story for every variant, with the words of the criterion next to each name.
const STORIES = {
  'shared/ui/FilterChip': [
    'Default', // обикновен
    'With Count', // с брой
    'Selected', // избран
    'Disabled', // изключен
    'Narrow Screen', // няколко на тесен екран
  ],
  'shared/ui/Segmented': [
    'Two Parts', // две части
    'Three Parts', // три части
    'Tabs', // табове
    'Wide', // широк
    'With Disabled Part', // с изключена част
  ],
  'shared/ui/SearchField': [
    'Empty', // празно
    'With Text', // с текст и бутон за изчистване
  ],
  'shared/ui/Popover': [
    'Closed', // затворен
    'Open Left', // отворен вляво
    'Open Right', // отворен вдясно
    'Long Content', // с дълго съдържание
  ],
};

// The look of the prototype, from its values and not from theme.css, so a change of the theme cannot pass unseen:
// invoicely-knowledge, prototype/invoicly-ui/src/tokens/tokens.css, line 14 (--color-bg-surface), line 15
// (--color-bg-surface-2, the grey of the tabs), line 17 (--color-bg-inverse, the chosen chip and part), line 23
// (--color-text-inverse), line 147 (--radius-2xl, the panel) and line 151 (--radius-pill).
const WHITE = [255, 255, 255];
const SURFACE_2 = [0xf4, 0xf5, 0xf8];
const INK = [0x16, 0x17, 0x1b];
const PANEL_RADIUS = 20;
const PHONE = { width: 375, height: 812 }; // ADR-001 §17
const DESKTOP = { width: 1280, height: 800 };

const rgbOf = (css) => (/rgba?\(([^)]+)\)/.exec(css)?.[1] ?? '').split(',').slice(0, 3).map((v) => Number.parseFloat(v));
// HSL tokens round to a channel ±1 of the hex of the prototype.
function assertColor(css, expected, what) {
  const got = rgbOf(css);
  assert.ok(
    got.length === 3 && got.every((v, i) => Math.abs(v - expected[i]) <= 1),
    `${what}: ${css} is not rgb(${expected.join(', ')})`,
  );
}

const box = (locator) => locator.evaluate((el) => el.getBoundingClientRect().toJSON());

// Radix starts to listen for a press outside the panel one task after it opens (a person cannot click sooner); this
// waits for that task in the page.
const settle = (page) => page.evaluate(() => new Promise((res) => window.setTimeout(res, 0)));

describe('INV-215: the filter components in the built Storybook', () => {
  let outDir;
  let sb;

  // Opens the story `name` of `title` alone, at `viewport`.
  async function open(title, name, viewport = DESKTOP) {
    const story = sb.storiesOf(title).find((e) => e.name === name);
    assert.ok(story, `Storybook has no story "${name}" with the title "${title}"`);
    return sb.openStory(story.id, viewport);
  }
  const close = (page) => page.close();

  before(async () => {
    let build;
    ({ outDir, build } = buildStorybook('invoicely-inv215-storybook-'));
    assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    sb = await serveStorybook(outDir);
  }, { timeout: 500_000 });

  after(async () => {
    if (sb) await sb.close();
    else if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  test('К13: Storybook has a story for every variant of the four components in the group "shared/ui"', () => {
    for (const [title, names] of Object.entries(STORIES)) {
      const shown = sb.storiesOf(title).map((e) => e.name);
      for (const name of names) assert.ok(shown.includes(name), `no story "${name}" in "${title}": ${shown.join(', ')} (К13)`);
    }
  });

  test('К1: the chip „Разходи 14“ is a white pill with the label and the count in digits of one width', async () => {
    const page = await open('shared/ui/FilterChip', 'With Count');
    const chip = page.getByRole('button', { name: /Разходи/ });
    const seen = await chip.evaluate((el) => {
      const css = getComputedStyle(el);
      const count = [...el.querySelectorAll('span')].find((s) => s.textContent === '14');
      return {
        text: el.textContent,
        bg: css.backgroundColor,
        radius: Number.parseFloat(css.borderRadius),
        height: el.offsetHeight,
        digits: count ? getComputedStyle(count).fontVariantNumeric : null,
      };
    });
    await close(page);
    assert.equal(seen.text, 'Разходи14');
    assertColor(seen.bg, WHITE, 'the chip is not white (К1)');
    assert.ok(seen.radius >= seen.height / 2, 'the chip is not a pill (К1)');
    assert.equal(seen.digits, 'tabular-nums', 'the count is not in digits of one width (К1)');
  });

  test('К2: the chosen chip is black with white text; Enter and Space choose a chip', async () => {
    const page = await open('shared/ui/FilterChip', 'Selected');
    const chosen = page.locator('#storybook-root button[aria-pressed="true"]');
    assert.equal(await chosen.count(), 1, 'the story „Selected“ has not exactly one chosen chip');
    const css = await chosen.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }));
    assertColor(css.bg, INK, 'the chosen chip is not black (К2)');
    assertColor(css.color, WHITE, 'the text of the chosen chip is not white (К2)');

    const income = page.getByRole('button', { name: /Приходи/ });
    await income.focus();
    await page.keyboard.press('Enter');
    assert.equal(await income.getAttribute('aria-pressed'), 'true', 'Enter does not choose the chip (К2)');
    const all = page.getByRole('button', { name: /Всички/ });
    await all.focus();
    await page.keyboard.press('Space');
    assert.equal(await all.getAttribute('aria-pressed'), 'true', 'Space does not choose the chip (К2)');
    assert.equal(await income.getAttribute('aria-pressed'), 'false');
    await close(page);
  });

  test('К2: the disabled chip is faded and takes no click', async () => {
    const page = await open('shared/ui/FilterChip', 'Disabled');
    const chip = page.locator('#storybook-root button[disabled]').first();
    assert.equal(await chip.count(), 1, 'the story „Disabled“ has no disabled chip');
    const before = await chip.getAttribute('aria-pressed');
    await chip.click({ force: true });
    assert.equal(await chip.getAttribute('aria-pressed'), before, 'the disabled chip took the click (К2)');
    const opacity = Number(await chip.evaluate((el) => getComputedStyle(el).opacity));
    await close(page);
    assert.ok(opacity < 1, `the disabled chip is not faded: opacity ${opacity} (К2)`);
  });

  test('К3: at 375 px the chips go on to a second row and the page does not scroll sideways', async () => {
    const page = await open('shared/ui/FilterChip', 'Narrow Screen', PHONE);
    const seen = await page.evaluate(() => ({
      tops: [...document.querySelectorAll('#storybook-root button')].map((b) => Math.round(b.getBoundingClientRect().top)),
      rights: [...document.querySelectorAll('#storybook-root button')].map((b) => b.getBoundingClientRect().right),
      scroll: document.documentElement.scrollWidth,
      width: window.innerWidth,
    }));
    await close(page);
    assert.ok(seen.tops.length >= 4, 'the story „Narrow Screen“ has fewer than four chips');
    assert.ok(new Set(seen.tops).size >= 2, 'the chips do not go on to a second row at 375 px (К3)');
    assert.ok(Math.max(...seen.rights) <= seen.width, 'a chip sticks out of the window at 375 px (К3)');
    assert.ok(seen.scroll <= seen.width, `the page scrolls sideways at 375 px: ${seen.scroll} > ${seen.width} (К3)`);
  });

  test('К4: „Разход“ / „Приход“ is one pill of two parts; the chosen „Разход“ is black with white text', async () => {
    const page = await open('shared/ui/Segmented', 'Two Parts');
    const group = page.getByRole('group');
    const seen = await group.evaluate((el) => {
      const css = getComputedStyle(el);
      const parts = [...el.querySelectorAll('button')];
      const chosen = parts.find((b) => b.getAttribute('aria-pressed') === 'true');
      return {
        parts: parts.map((b) => b.textContent),
        name: el.getAttribute('aria-label'),
        bg: css.backgroundColor,
        radius: Number.parseFloat(css.borderRadius),
        height: el.offsetHeight,
        chosen: chosen && { text: chosen.textContent, bg: getComputedStyle(chosen).backgroundColor, color: getComputedStyle(chosen).color },
      };
    });
    await close(page);
    assert.deepEqual(seen.parts, ['Разход', 'Приход']);
    assert.ok(seen.name, 'the group has no name for a screen reader (К4)');
    assertColor(seen.bg, WHITE, 'the pill is not white (К4)');
    assert.ok(seen.radius >= seen.height / 2, 'the group is not one pill (К4)');
    assert.equal(seen.chosen?.text, 'Разход');
    assertColor(seen.chosen.bg, INK, 'the chosen part is not black (К4)');
    assertColor(seen.chosen.color, WHITE, 'the text of the chosen part is not white (К4)');
  });

  test('К5: the tabs are on grey, and the real arrows, Home and End move the choice and the focus', async () => {
    const page = await open('shared/ui/Segmented', 'Tabs');
    const list = page.getByRole('tablist');
    assertColor(await list.evaluate((el) => getComputedStyle(el).backgroundColor), SURFACE_2, 'the tabs are not on grey (К5)');
    const tabs = page.getByRole('tab');
    const names = await tabs.allTextContents();
    assert.ok(names.length >= 3, 'the story „Tabs“ has fewer than three tabs');
    const selected = async () => page.locator('[role="tab"][aria-selected="true"]').textContent();
    const focused = async () => page.evaluate(() => document.activeElement?.textContent);
    await page.locator('[role="tab"][aria-selected="true"]').focus();
    await page.keyboard.press('End');
    assert.equal(await selected(), names.at(-1));
    assert.equal(await focused(), names.at(-1));
    await page.keyboard.press('ArrowRight');
    assert.equal(await selected(), names[0], 'ArrowRight does not go from the last tab to the first (К5)');
    assert.equal(await focused(), names[0]);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await selected(), names.at(-1), 'ArrowLeft does not go from the first tab to the last (К5)');
    await page.keyboard.press('Home');
    assert.equal(await selected(), names[0], 'Home does not go to the first tab (К5)');
    await close(page);
  });

  test('К6: the wide Segmented takes the whole width and its parts are equal', async () => {
    const page = await open('shared/ui/Segmented', 'Wide');
    const seen = await page.getByRole('group').evaluate((el) => ({
      width: el.getBoundingClientRect().width,
      container: el.parentElement.getBoundingClientRect().width,
      parts: [...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().width),
    }));
    await close(page);
    assert.ok(Math.abs(seen.width - seen.container) <= 1, `the wide Segmented is ${seen.width} px in ${seen.container} px (К6)`);
    assert.ok(seen.parts.length >= 2);
    assert.ok(Math.max(...seen.parts) - Math.min(...seen.parts) <= 1, `the parts are not equal: ${seen.parts.join(', ')} (К6)`);
  });

  test('К7: SearchField is a white pill with the magnifier on the left of the field', async () => {
    const page = await open('shared/ui/SearchField', 'Empty');
    const input = page.getByRole('searchbox', { name: 'Търси фирма или ЕИК' });
    const seen = await input.evaluate((el) => {
      const pill = el.parentElement;
      const css = getComputedStyle(pill);
      const icon = pill.querySelector('svg');
      return {
        placeholder: el.getAttribute('placeholder'),
        bg: css.backgroundColor,
        radius: Number.parseFloat(css.borderRadius),
        height: pill.offsetHeight,
        iconRight: icon?.getBoundingClientRect().right,
        inputLeft: el.getBoundingClientRect().left,
      };
    });
    await close(page);
    assert.equal(seen.placeholder, 'Търси фирма или ЕИК');
    assertColor(seen.bg, WHITE, 'the search field is not white (К7)');
    assert.ok(seen.radius >= seen.height / 2, 'the search field is not a pill (К7)');
    assert.ok(seen.iconRight !== undefined && seen.iconRight <= seen.inputLeft, 'the magnifier is not on the left of the field (К7)');
  });

  test('К8: with text, the one clear button is on the right (the browser shows no clear button of its own)', async () => {
    const page = await open('shared/ui/SearchField', 'With Text');
    const input = page.getByRole('searchbox');
    const clear = page.getByRole('button', { name: 'Изчисти търсенето' });
    const [field, button] = [await box(input), await box(clear)];
    // Chromium draws its own clear button inside a field type="search" unless a style hides it; getComputedStyle does
    // not read that part of the field, so the test looks for the rule in the styles of the page.
    const native = await page.evaluate(() => {
      const rules = (list) => [...list].flatMap((r) => [r, ...(r.cssRules ? rules(r.cssRules) : [])]);
      const hide = [...document.styleSheets]
        .flatMap((sheet) => rules(sheet.cssRules))
        .find((r) => r.selectorText?.includes('::-webkit-search-cancel-button'));
      return hide ? hide.style.getPropertyValue('appearance') || hide.style.getPropertyValue('-webkit-appearance') : 'auto';
    });
    await clear.click();
    assert.equal(await input.inputValue(), '');
    assert.ok(await input.evaluate((el) => el === document.activeElement), 'the focus is not back in the field (К8)');
    await close(page);
    assert.ok(button.left >= field.right - 1, 'the clear button is not on the right of the field (К8)');
    assert.equal(native, 'none', 'the browser shows its own clear button next to ours (К8)');
  });

  test('К9: the open panel is white, rounded, with a soft shadow, under its button', async () => {
    const page = await open('shared/ui/Popover', 'Closed');
    const trigger = page.locator('#storybook-root button[aria-haspopup="dialog"]');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByRole('dialog').count(), 0, 'the closed panel is in the page (К9)');
    await trigger.click();
    const panel = page.getByRole('dialog');
    await panel.waitFor();
    const css = await panel.evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, radius: Number.parseFloat(s.borderTopLeftRadius), shadow: s.boxShadow, inside: el.contains(document.activeElement) };
    });
    const [t, p] = [await box(trigger), await box(panel)];
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assertColor(css.bg, WHITE, 'the panel is not white (К9)');
    assert.equal(css.radius, PANEL_RADIUS, 'the panel is not rounded as the prototype (К9)');
    assert.notEqual(css.shadow, 'none', 'the panel has no shadow (К9)');
    assert.ok(css.inside, 'the focus did not go into the panel (К9)');
    assert.ok(p.top >= t.bottom, 'the panel is not under its button (К9)');
    await close(page);
  });

  test('К10: Esc closes the panel and gives the focus back; a click inside keeps it open, a click outside closes it', async () => {
    const page = await open('shared/ui/Popover', 'Closed');
    const trigger = page.locator('#storybook-root button[aria-haspopup="dialog"]');
    const panel = page.getByRole('dialog');
    await trigger.click();
    await panel.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await panel.count(), 0, 'Esc does not close the panel (К10)');
    // Radix gives the focus back a tick after the panel is gone.
    const back = await page
      .waitForFunction(() => document.activeElement?.getAttribute('aria-haspopup') === 'dialog', null, { timeout: 2000 })
      .then(() => true, () => false);
    assert.ok(back, 'Esc does not give the focus back to the button (К10)');

    await trigger.click();
    await panel.waitFor();
    await settle(page);
    const p = await box(panel);
    await page.mouse.click(p.left + 10, p.bottom - 10);
    assert.equal(await panel.count(), 1, 'a click inside closed the panel (К10)');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    await page.mouse.click(p.right + 40, p.bottom + 40);
    await panel.waitFor({ state: 'detached' });
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false', 'a click outside does not close the panel (К10)');
    await close(page);
  });

  test('К11: „вляво“ aligns the left edges, „вдясно“ the right edges', async () => {
    for (const [name, edge] of [['Open Left', 'left'], ['Open Right', 'right']]) {
      const page = await open('shared/ui/Popover', name);
      const trigger = page.locator('#storybook-root button[aria-haspopup="dialog"]');
      const panel = page.getByRole('dialog');
      await panel.waitFor();
      const [t, p] = [await box(trigger), await box(panel)];
      await close(page);
      assert.ok(Math.abs(t[edge] - p[edge]) <= 1, `„${name}“: the ${edge} edge of the panel is ${p[edge]}, of the button ${t[edge]} (К11)`);
    }
  });

  test('К11: at 375 px the panel stays inside the window and the page does not scroll sideways', async () => {
    for (const name of ['Open Left', 'Open Right', 'Long Content']) {
      const page = await open('shared/ui/Popover', name, PHONE);
      const panel = page.getByRole('dialog');
      await panel.waitFor();
      const p = await box(panel);
      const page2 = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
      await close(page);
      assert.ok(p.left >= 0 && p.right <= PHONE.width, `„${name}“ at 375 px: the panel is ${p.left}…${p.right} (К11)`);
      assert.ok(page2.scroll <= page2.width, `„${name}“ at 375 px: the page scrolls sideways (К11)`);
    }
  });

  test('К11: content higher than the panel scrolls inside it', async () => {
    const page = await open('shared/ui/Popover', 'Long Content');
    const panel = page.getByRole('dialog');
    await panel.waitFor();
    const seen = await panel.evaluate((el) => ({
      overflow: getComputedStyle(el).overflowY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      bottom: el.getBoundingClientRect().bottom,
      window: window.innerHeight,
    }));
    await close(page);
    assert.ok(['auto', 'scroll'].includes(seen.overflow), `the panel does not scroll: overflow-y ${seen.overflow} (К11)`);
    assert.ok(seen.scrollHeight > seen.clientHeight, 'the long content is not higher than the panel (К11)');
    assert.ok(seen.bottom <= seen.window, 'the panel goes below the window (К11)');
  });

  test('К12: in every story the focus is seen on every element that takes a click, reached with Tab only', async () => {
    const lines = [];
    for (const [title, names] of Object.entries(STORIES)) {
      for (const name of names) {
        const page = await open(title, name);
        // The look of every element that takes a click (and of the pill around it) before it has the focus. A
        // visible focus is a change of the outline or of the ring (box-shadow) of the element or of its pill. An open
        // panel has the focus inside it from the start; it gets it back after the look is taken, so that Tab walks on
        // inside it (a Tab from the top of the page would leave the panel, and that closes it).
        await page.evaluate(() => {
          const start = document.activeElement;
          start?.blur?.();
          const look = (el) => {
            const s = getComputedStyle(el);
            return `${s.boxShadow}|${s.outlineStyle}|${s.outlineWidth}`;
          };
          [...document.querySelectorAll('button, input, [href], [tabindex]')].forEach((el, i) => {
            el.dataset.inv215Id = String(i);
            el.dataset.inv215Blur = `${look(el)}#${look(el.parentElement)}`;
          });
          if (start?.closest('[role="dialog"]')) start.focus();
        });
        const seen = new Set();
        for (let i = 0; i < 20; i += 1) {
          await page.keyboard.press('Tab');
          const focused = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            // The invisible guards Radix puts at the edges of the page while a panel is open take no click.
            if (el.hasAttribute('data-radix-focus-guard')) return { id: el.dataset.inv215Id, guard: true };
            const look = (x) => {
              const s = getComputedStyle(x);
              return `${s.boxShadow}|${s.outlineStyle}|${s.outlineWidth}`;
            };
            return {
              id: el.dataset.inv215Id ?? el.outerHTML.slice(0, 80),
              what: `${el.tagName.toLowerCase()} "${el.getAttribute('aria-label') ?? el.textContent}"`,
              blur: el.dataset.inv215Blur,
              focus: `${look(el)}#${look(el.parentElement)}`,
            };
          });
          if (!focused || seen.has(focused.id)) break;
          seen.add(focused.id);
          if (focused.guard) continue;
          if (focused.blur === undefined || focused.blur === focused.focus) lines.push(`${title} › ${name}: no visible focus on ${focused.what}`);
        }
        if (seen.size === 0) lines.push(`${title} › ${name}: Tab reaches nothing`);
        await close(page);
      }
    }
    assert.deepEqual(lines, []); // К12
  });
});
