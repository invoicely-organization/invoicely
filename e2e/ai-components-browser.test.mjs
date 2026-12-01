// INV-216: AiLine and AiBox in a real browser (Playwright, ADR-001 §16, §17), over their stories in the built Storybook:
// the colours, the sizes and the places on the screen, the wrapping, the widths of 1280 and 375 px, the keyboard, axe
// with the contrast. К1–К9. The parts, the heading and the variants are also tested next to the components in jsdom
// (apps/web/src/shared/ui/ai-line.test.tsx, ai-box.test.tsx); К9 on the code is e2e/ai-components-rules.test.mjs.
//
// The look is compared with the values of the prototype, not with theme.css, so a change of the theme cannot pass
// unseen: invoicely-knowledge, prototype/html/invoicly-prototype.html, lines 11–26 (--surface-2 #f4f5f8, --ink
// #16171b, --muted #666b77, --accent #e4682c, --warn #8d5b0d, --warn-soft #faefd4), lines 372–373 (`.ai-line`: 13.5px,
// muted, the spark in --accent) and lines 455–460 (`.aibox`: radius 14px, the text 13.5px in --ink, the heading bold;
// `.warn`: the soft yellow and the heading in --warn).
//
// Contract this test assumes:
// - the stories have the titles "shared/ui/AiLine" and "shared/ui/AiBox" and the export names in STORIES below;
// - AiLine/Short shows „AI: фирмата е получател, значи е разход“; AiLine/Long one line longer than its column;
//   AiLine/TwoLines two lines one under the other;
// - AiBox/Default is the grey box „AI: Необичайна сума“ with „Сумата е 3 пъти над обичайната за този доставчик.“;
//   AiBox/Signal a yellow one; AiBox/WithActions and AiBox/NarrowScreen a yellow one with the buttons „Наред е“ and
//   „Защо е наред?“; AiBox/WithoutText a box with only its heading;
// - AiLine is [data-slot="ai-line"], AiBox [data-slot="ai-box"], and the spark of each is its <svg>.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  box, buildStorybook, keyboardAndAxeProblems, pageScrollsSideways, removeStorybookBuild, serveStorybook, storyId,
} from './support/storybook.mjs';

const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 }; // ADR-001 §17

// The prototype (see the head of the file).
const SURFACE_2 = [244, 245, 248];
const INK = [22, 23, 27];
const MUTED = [102, 107, 119];
const ACCENT = [228, 104, 44];
const WARN = [141, 91, 13];
const WARN_SOFT = [250, 239, 212];
const SMALL_TEXT = 13.5;
const BOX_RADIUS = 14;

// К8: "в група „shared/ui“ има история за всеки вариант", with the words of the criterion next to each name.
const STORIES = {
  'shared/ui/AiLine': [
    'Short', // кратък текст
    'Long', // дълъг текст
    'TwoLines', // два реда един под друг
  ],
  'shared/ui/AiBox': [
    'Default', // обикновена
    'Signal', // сигнал
    'WithActions', // с бутони
    'WithoutText', // без текст
    'NarrowScreen', // тесен екран
  ],
};
const NARROW = new Set(['shared/ui/AiBox:NarrowScreen']);

const rgbOf = (css) => (/rgba?\(([^)]+)\)/.exec(css)?.[1] ?? '').split(',').slice(0, 3).map((v) => Number.parseFloat(v));
// The tokens are HSL, which rounds a channel to ±1 of the hex of the prototype.
const sameColour = (css, rgb) => {
  const got = rgbOf(css);
  return got.length === 3 && got.every((v, i) => Math.abs(v - rgb[i]) <= 1);
};
const style = (locator, prop) => locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const near = (a, b, d = 1) => Math.abs(a - b) <= d;

// WCAG 2.1, "contrast ratio" and "relative luminance", of two [r, g, b].
function contrast(a, b) {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The boxes of the lines of the text inside `locator`, as the browser laid them out.
const textLines = (locator) =>
  locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    // A line can be cut into more rects (a space, a quote); one line is one top.
    const lines = [];
    for (const r of rects) {
      const line = lines.find((l) => Math.abs(l.top - r.top) < 2);
      if (line) {
        line.left = Math.min(line.left, r.left);
        line.right = Math.max(line.right, r.right);
        line.bottom = Math.max(line.bottom, r.bottom);
      } else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    return lines.sort((x, y) => x.top - y.top);
  });

describe('INV-216: AiLine and AiBox in the built Storybook', () => {
  let outDir;
  let storybook;
  const open = (title, name, viewport = WIDE) => storybook.openStory(storyId(title, name), viewport);

  before(async () => {
    let build;
    ({ outDir, build } = buildStorybook('invoicely-inv216-storybook-'));
    assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    storybook = await serveStorybook(outDir);
  }, { timeout: 500_000 });

  after(async () => {
    if (storybook) await storybook.close();
    else if (outDir) removeStorybookBuild(outDir);
  });

  test('К8: the group "shared/ui" has a story for every variant of AiLine and AiBox', () => {
    const ids = new Set(storybook.stories().map((e) => e.id));
    const missing = Object.entries(STORIES).flatMap(([title, names]) =>
      names.map((name) => storyId(title, name)).filter((id) => !ids.has(id)),
    );
    assert.deepEqual(missing, [], 'stories missing from Storybook (К8)');
  });

  test('К1: one line: the orange spark in front, the small muted text next to it, and a screen reader reads only the text', async () => {
    const page = await open('shared/ui/AiLine', 'Short');
    try {
      const line = page.locator('#storybook-root [data-slot="ai-line"]');
      assert.equal(await line.count(), 1, 'the story Short does not show one AiLine (К1)');
      const text = line.getByText('AI: фирмата е получател, значи е разход', { exact: true });
      const spark = line.locator('svg');
      const lines = await textLines(text);
      assert.equal(lines.length, 1, `the short text is not one line: ${lines.length} lines (К1)`);
      const [s, t] = [await box(spark), await box(text)];
      assert.ok(s.right <= t.left, 'the spark is not in front of the text (К1)');
      const middle = (s.top + s.bottom) / 2;
      assert.ok(middle >= lines[0].top && middle <= lines[0].bottom, 'the spark is not on the line of the text (К1)');
      assert.ok(sameColour(await style(spark, 'color'), ACCENT), `the spark is not the orange ${ACCENT} (К1)`);
      assert.ok(sameColour(await style(text, 'color'), MUTED), `the text is not the muted ${MUTED} (К1)`);
      assert.ok(near(Number.parseFloat(await style(text, 'font-size')), SMALL_TEXT, 0.5), 'the text is not the small 13.5 px (К1)');
      // К1 "Искрата е украса (aria-hidden); екранният четец чете само текста".
      assert.equal(await line.ariaSnapshot(), '- paragraph: "AI: фирмата е получател, значи е разход"');
    } finally {
      await page.close();
    }
  });

  test('К2: a longer text wraps under the start of the text, the spark stays at the top on the left; at 375 px no sideways scroll', async () => {
    for (const viewport of [WIDE, PHONE]) {
      const page = await open('shared/ui/AiLine', 'Long', viewport);
      try {
        const line = page.locator('#storybook-root [data-slot="ai-line"]');
        const spark = line.locator('svg');
        const text = line.locator('span').last();
        const lines = await textLines(text);
        const at = `at ${viewport.width} px`;
        assert.ok(lines.length >= 2, `the long text does not wrap ${at} (К2)`);
        const s = await box(spark);
        for (const l of lines) {
          assert.ok(near(l.left, lines[0].left), `a line of the text does not start where the first does ${at} (К2)`);
          assert.ok(l.left >= s.right, `a line of the text goes under the spark ${at} (К2)`);
        }
        const middle = (s.top + s.bottom) / 2;
        assert.ok(middle >= lines[0].top && middle <= lines[0].bottom, `the spark is not on the first line ${at} (К2)`);
        assert.ok(near(s.left, (await box(line)).left), `the spark is not on the left ${at} (К2)`);
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways ${at} (К2)`);
      } finally {
        await page.close();
      }
    }
  });

  test('К3: two lines one under the other: the sparks in one column, the texts in one column, the same gap at any width', async () => {
    const gaps = [];
    for (const viewport of [WIDE, PHONE]) {
      const page = await open('shared/ui/AiLine', 'TwoLines', viewport);
      try {
        const lines = page.locator('#storybook-root [data-slot="ai-line"]');
        assert.equal(await lines.count(), 2, 'the story TwoLines does not show two lines (К3)');
        const [a, b] = [await box(lines.nth(0)), await box(lines.nth(1))];
        const [sa, sb] = [await box(lines.nth(0).locator('svg')), await box(lines.nth(1).locator('svg'))];
        const [ta, tb] = [await box(lines.nth(0).locator('span').last()), await box(lines.nth(1).locator('span').last())];
        const at = `at ${viewport.width} px`;
        assert.ok(b.top > a.bottom, `the second line is not under the first ${at} (К3)`);
        assert.ok(near(sa.left, sb.left, 0.5), `the sparks are not one under the other ${at} (К3)`);
        assert.ok(near(ta.left, tb.left, 0.5), `the texts do not start in one column ${at} (К3)`);
        gaps.push(b.top - a.bottom);
        // The line adds no space of its own: the gap is the one of the stack of the screen.
        for (const m of ['margin-top', 'margin-bottom']) assert.equal(await style(lines.nth(0), m), '0px', `AiLine has its own ${m} (К3)`);
      } finally {
        await page.close();
      }
    }
    assert.ok(gaps.every((g) => g > 0 && near(g, gaps[0], 0.5)), `the gap between the lines is not the same: ${gaps.join(', ')} px (К3)`);
  });

  test('К4: the ordinary box is grey with rounded corners: the spark, the bold heading „AI: Необичайна сума“ and the text under it', async () => {
    const page = await open('shared/ui/AiBox', 'Default');
    try {
      const aiBox = page.locator('#storybook-root [data-slot="ai-box"]');
      assert.ok(sameColour(await style(aiBox, 'background-color'), SURFACE_2), `the box is not the grey ${SURFACE_2} (К4)`);
      assert.ok(near(Number.parseFloat(await style(aiBox, 'border-top-left-radius')), BOX_RADIUS), 'the corners are not the 14 px of the prototype (К4)');
      const heading = aiBox.getByRole('heading', { level: 2, name: 'AI: Необичайна сума' });
      assert.equal(await heading.count(), 1, 'the heading is not a heading for a screen reader (К4)');
      assert.ok(Number(await style(heading, 'font-weight')) >= 700, 'the heading is not bold (К4)');
      assert.ok(sameColour(await style(heading, 'color'), INK), 'the heading of the grey box is not the dark text (К4)');
      const text = aiBox.getByText('Сумата е 3 пъти над обичайната за този доставчик.', { exact: true });
      const [s, h, t] = [await box(aiBox.locator('svg')), await box(heading), await box(text)];
      assert.ok(t.top >= h.bottom - 1, 'the text is not under the heading (К4)');
      assert.ok(s.right <= h.left, 'the spark is not in front of the heading (К4)');
      const first = (await textLines(heading))[0];
      const middle = (s.top + s.bottom) / 2;
      assert.ok(middle >= first.top && middle <= first.bottom, 'the spark is not on the line of the heading (К4)');
      assert.ok(sameColour(await style(text, 'color'), INK), 'the text of the box is not the dark text of the prototype (К4)');
      assert.ok(near(Number.parseFloat(await style(text, 'font-size')), SMALL_TEXT, 0.5), 'the text is not 13.5 px (К4)');
      assert.equal(await aiBox.getByRole('button').count(), 0, 'the box without buttons shows buttons (К6)');
    } finally {
      await page.close();
    }
  });

  test('К5: the signal is the soft yellow with the heading in the colour of a warning, and the heading starts with words', async () => {
    const page = await open('shared/ui/AiBox', 'Signal');
    try {
      const aiBox = page.locator('#storybook-root [data-slot="ai-box"]');
      assert.ok(sameColour(await style(aiBox, 'background-color'), WARN_SOFT), `the signal is not the soft yellow ${WARN_SOFT} (К5)`);
      const heading = aiBox.getByRole('heading', { level: 2 });
      assert.ok(sameColour(await style(heading, 'color'), WARN), `the heading is not the colour of a warning ${WARN} (К5)`);
      assert.match(await heading.innerText(), /^\p{L}/u, 'the heading of the signal does not start with words (К5)');
    } finally {
      await page.close();
    }
  });

  test('К6: „Наред е“ and „Защо е наред?“ are under the text, in one row in their order; at 375 px one under the other', async () => {
    for (const [name, viewport, row] of [['WithActions', WIDE, true], ['WithActions', PHONE, false], ['NarrowScreen', PHONE, false]]) {
      const page = await open('shared/ui/AiBox', name, viewport);
      try {
        const aiBox = page.locator('#storybook-root [data-slot="ai-box"]');
        const buttons = aiBox.getByRole('button');
        const at = `${name} at ${viewport.width} px`;
        assert.deepEqual(await buttons.allInnerTexts(), ['Наред е', 'Защо е наред?'], `the buttons are not in the order given (${at}, К6)`);
        const text = await box(aiBox.locator('p'));
        const [a, b] = [await box(buttons.nth(0)), await box(buttons.nth(1))];
        assert.ok(a.top >= text.bottom && b.top >= text.bottom, `the buttons are not under the text (${at}, К6)`);
        if (row) {
          assert.ok(near(a.top, b.top), `the buttons are not in one row (${at}, К6)`);
          assert.ok(a.right <= b.left, `„Наред е“ is not first in the row (${at}, К6)`);
        } else {
          assert.ok(b.top >= a.bottom, `the buttons are not one under the other (${at}, К6)`);
          assert.ok(near(a.left, b.left), `the buttons under each other do not start in one column (${at}, К6)`);
        }
        assert.ok(b.right <= (await box(aiBox)).right, `a button goes out of the box (${at}, К6)`);
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways (${at}, К6)`);
      } finally {
        await page.close();
      }
    }
  });

  test('К6: without text the box shows only its heading', async () => {
    const page = await open('shared/ui/AiBox', 'WithoutText');
    try {
      const aiBox = page.locator('#storybook-root [data-slot="ai-box"]');
      assert.equal(await aiBox.getByRole('heading').count(), 1, 'the box without text has no heading (К6)');
      assert.equal(await aiBox.locator('p').count(), 0, 'the box without text shows a text (К6)');
      assert.equal(await aiBox.getByRole('button').count(), 0, 'the box without text shows buttons (К6)');
      assert.equal(await aiBox.innerText(), await aiBox.getByRole('heading').innerText(), 'the box shows more than its heading (К6)');
    } finally {
      await page.close();
    }
  });

  test('К7: every story with the keyboard only: the focus shows on every button, and axe (with the contrast) finds nothing', async () => {
    const problems = [];
    for (const [title, names] of Object.entries(STORIES)) {
      for (const name of names) {
        const page = await open(title, name, NARROW.has(`${title}:${name}`) ? PHONE : WIDE);
        try {
          problems.push(...(await keyboardAndAxeProblems(page, `${title} › ${name}`)));
        } finally {
          await page.close();
        }
      }
    }
    assert.deepEqual(problems, [], 'the keyboard or axe (К7)');
  });

  test('К7: the muted text is at least 4.5:1 on the grey and on the yellow box, and so are the text and the heading of each', async () => {
    const colours = {};
    let page = await open('shared/ui/AiLine', 'Short');
    try {
      colours.muted = rgbOf(await style(page.locator('#storybook-root [data-slot="ai-line"]'), 'color'));
    } finally {
      await page.close();
    }
    for (const name of ['Default', 'Signal']) {
      page = await open('shared/ui/AiBox', name);
      try {
        const aiBox = page.locator('#storybook-root [data-slot="ai-box"]');
        colours[name] = {
          background: rgbOf(await style(aiBox, 'background-color')),
          heading: rgbOf(await style(aiBox.getByRole('heading'), 'color')),
          text: rgbOf(await style(aiBox.locator('p'), 'color')),
        };
      } finally {
        await page.close();
      }
    }
    for (const name of ['Default', 'Signal']) {
      const { background, heading, text } = colours[name];
      const pairs = { 'the muted text': colours.muted, 'the heading': heading, 'the text': text };
      for (const [what, colour] of Object.entries(pairs)) {
        const ratio = contrast(colour, background);
        assert.ok(ratio >= 4.5, `${what} on the ${name} box is ${ratio.toFixed(2)}:1, below 4.5:1 (К7)`);
      }
    }
  });

  test('К9: in every story the spark is the brand orange, and no text is', async () => {
    const problems = [];
    for (const [title, names] of Object.entries(STORIES)) {
      for (const name of names) {
        const page = await open(title, name);
        try {
          const seen = await page.locator('#storybook-root').evaluate((root) => {
            const sparks = [...root.querySelectorAll('[data-slot="ai-line"] svg, [data-slot="ai-box"] svg')].map((s) => getComputedStyle(s).color);
            const texts = [...root.querySelectorAll('*')]
              .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ''))
              .map((el) => ({ text: el.textContent.trim().slice(0, 30), color: getComputedStyle(el).color }));
            return { sparks, texts };
          });
          const where = `${title} › ${name}`;
          if (seen.sparks.length === 0) problems.push(`${where}: no spark`);
          for (const c of seen.sparks) if (!sameColour(c, ACCENT)) problems.push(`${where}: a spark is ${c}, not the brand orange`);
          for (const t of seen.texts) if (sameColour(t.color, ACCENT)) problems.push(`${where}: the text „${t.text}“ is the brand orange`);
        } finally {
          await page.close();
        }
      }
    }
    assert.deepEqual(problems, [], 'the colour of the spark and of the text (К9)');
  });
});
