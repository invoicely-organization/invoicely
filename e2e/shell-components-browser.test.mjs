// INV-213: the shared parts of the top of the screen (Logo, IconButton, NavPills, FirmDot, FirmPill, PageHeader) in a
// real browser (Playwright, ADR-001 §16), over their stories in the built Storybook: the real Tab, Enter and Space, the
// visible focus, the widths of 375, 767 and 768 px, the places on the screen, and axe with the contrast. The unit tests
// next to each component (apps/web/src/components/*.test.tsx) check the same criteria in jsdom where it can.
//
// Contract this test assumes (the stories are the examples of К15, so the test opens them by name):
// - the titles are "components/<Name>" and the stories are the ones in STORIES below;
// - the links of the stories point to "#dashboard" (Logo, the link back of PageHeader) and "#dashboard", "#tasks",
//   "#documents", "#sales" (the points of NavPills), so Enter on a link shows in location.hash;
// - in NavPills/WithButton „Още“ and in FirmPill/WithFirm the pill flip `aria-expanded` on their action, so Enter and
//   Space show in that attribute;
// - NavPills/Narrow has the current point „Продажби“, the fourth, which does not fit in 375 px without the scroll.
// The functions passed to page.evaluate run in the browser, where these globals exist:
/* global document, getComputedStyle */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  box, buildStorybook, focusIsVisible, hash, keyboardAndAxeProblems, pageScrollsSideways, removeStorybookBuild, serveStorybook, storyId,
} from './support/storybook.mjs';

const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 }; // К7, К13
const LONG = 'Много Дълго Име На Една Тестова Фирма За Проверка ЕООД'; // К10

// К15: "в група „components“ има история за всеки вариант".
const STORIES = {
  'components/Logo': ['AsLink', 'Text', 'Compact'],
  'components/IconButton': ['Tones', 'WithDot', 'Pressed', 'Disabled'],
  'components/NavPills': ['WithCurrent', 'WithButton', 'Narrow'],
  'components/FirmDot': ['Colors'],
  'components/FirmPill': ['WithFirm', 'AllFirms', 'LongName', 'Open'],
  'components/PageHeader': ['TitleOnly', 'WithAction', 'Full', 'Narrow'],
};
const NARROW = new Set(['components/NavPills:Narrow', 'components/PageHeader:Narrow']);

const activeText = (page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');

describe('INV-213: the shared parts of the top of the screen, in the built Storybook', () => {
  let outDir;
  let storybook;
  const open = (title, name, viewport = WIDE) => storybook.openStory(storyId(title, name), viewport);

  before(async () => {
    let build;
    ({ outDir, build } = buildStorybook('invoicely-inv213-storybook-'));
    assert.equal(build.status, 0, `build-storybook failed:\n${`${build.stdout}\n${build.stderr}`.slice(-4000)}`);
    storybook = await serveStorybook(outDir);
  }, { timeout: 500_000 });

  after(async () => {
    if (storybook) await storybook.close();
    else if (outDir) removeStorybookBuild(outDir);
  });

  test('К15: the group "components" has a story for every variant of the six parts', () => {
    const ids = new Set(storybook.stories().map((e) => e.id));
    const missing = Object.entries(STORIES).flatMap(([title, names]) =>
      names.map((name) => storyId(title, name)).filter((id) => !ids.has(id)),
    );
    assert.deepEqual(missing, [], 'stories missing from Storybook (К15)');
  });

  test('К1: the logo is a white pill, the orange square behind on the top left, the black one in front on the bottom right', async () => {
    const page = await open('components/Logo', 'Text');
    try {
      const seen = await page.evaluate(() => {
        const logo = document.querySelector('#storybook-root [data-slot="logo"]');
        const [behind, front] = logo.querySelector('[aria-hidden="true"]').children;
        const a = behind.getBoundingClientRect();
        const b = front.getBoundingClientRect();
        // The middle of the part where they overlap shows the square in front.
        const atOverlap = document.elementFromPoint((b.left + a.right) / 2, (b.top + a.bottom) / 2);
        return {
          pill: getComputedStyle(logo).backgroundColor,
          round: Number.parseFloat(getComputedStyle(logo).borderRadius) >= logo.offsetHeight / 2,
          text: logo.innerText.trim(),
          behind: { color: getComputedStyle(behind).backgroundColor, left: a.left, top: a.top },
          front: { color: getComputedStyle(front).backgroundColor, right: b.right, bottom: b.bottom },
          overlap: a.right > b.left && a.bottom > b.top,
          onTop: atOverlap === front,
        };
      });
      assert.equal(seen.pill, 'rgb(255, 255, 255)', 'the logo is not white (К1)');
      assert.ok(seen.round, 'the logo is not a pill (К1)');
      assert.equal(seen.text, 'Invoicely'); // К1
      assert.ok(seen.behind.left < seen.front.right && seen.behind.top < seen.front.bottom, 'the squares are not top left and bottom right (К1)');
      assert.ok(seen.overlap, 'the squares do not overlap (К1)');
      assert.ok(seen.onTop, 'the black square is not in front (К1)');
      assert.notEqual(seen.behind.color, seen.front.color);
    } finally {
      await page.close();
    }
  });

  test('К2: with an address the logo is a link: Tab reaches it, the focus shows, Enter opens it', async () => {
    const page = await open('components/Logo', 'AsLink');
    try {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'A', 'Tab does not reach the logo (К2)');
      assert.equal(await activeText(page), 'Invoicely');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `no visible focus on ${focus.what} (К2)`);
      await page.keyboard.press('Enter');
      assert.equal(await hash(page), '#dashboard', 'Enter does not open the link of the logo (К2)');
    } finally {
      await page.close();
    }
  });

  test('К2: without an address the logo is text that Tab does not reach; the compact one is smaller and narrower', async () => {
    const page = await open('components/Logo', 'Text');
    const compactPage = await open('components/Logo', 'Compact');
    try {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement === document.body), true, 'Tab reaches the logo without an address (К2)');
      const measure = (p) =>
        p.locator('#storybook-root [data-slot="logo"]').first().evaluate((el) => {
          const cs = getComputedStyle(el);
          return { font: Number.parseFloat(cs.fontSize), left: Number.parseFloat(cs.paddingLeft), right: Number.parseFloat(cs.paddingRight) };
        });
      const normal = await measure(page);
      const compact = await measure(compactPage);
      assert.ok(compact.font < normal.font, `the compact text is not smaller: ${compact.font} vs ${normal.font} (К2)`);
      assert.ok(compact.left < normal.left && compact.right < normal.right, 'the compact padding is not narrower (К2)');
    } finally {
      await page.close();
      await compactPage.close();
    }
  });

  test('К3, К4: IconButton is round, has its name, three backgrounds, the dot top right, black when pressed, faded when off', async () => {
    const tones = await open('components/IconButton', 'Tones');
    const dot = await open('components/IconButton', 'WithDot');
    const pressed = await open('components/IconButton', 'Pressed');
    const disabled = await open('components/IconButton', 'Disabled');
    try {
      const looks = await tones.locator('#storybook-root button').evaluateAll((els) =>
        els.map((el) => ({
          name: el.getAttribute('aria-label'),
          bg: getComputedStyle(el).backgroundColor,
          round: Number.parseFloat(getComputedStyle(el).borderRadius) >= el.offsetHeight / 2,
          size: [el.offsetWidth, el.offsetHeight],
        })),
      );
      assert.equal(looks.length, 3, 'the story Tones does not show three buttons (К3)');
      assert.ok(looks.every((l) => l.name && l.round && l.size[0] === 40 && l.size[1] === 40), `not round 40 px buttons with a name: ${JSON.stringify(looks)} (К3)`);
      // White, the grey of a row in a card (#f4f5f8 in the prototype, --surface-2), and no background.
      assert.deepEqual(looks.map((l) => l.bg), ['rgb(255, 255, 255)', 'rgb(244, 245, 248)', 'rgba(0, 0, 0, 0)'], 'the three backgrounds (К3)');

      const [button, red] = await Promise.all([
        box(dot.locator('#storybook-root button').first()),
        box(dot.locator('#storybook-root button span[aria-hidden="true"]').first()),
      ]);
      const cx = button.left + button.width / 2;
      const cy = button.top + button.height / 2;
      assert.ok(red.left >= cx && red.right <= button.right && red.bottom <= cy && red.top >= button.top, 'the dot is not on the top right of the button (К4)');

      const on = await pressed.locator('#storybook-root button[aria-pressed="true"]').first().evaluate((el) => ({
        bg: getComputedStyle(el).backgroundColor,
        icon: getComputedStyle(el.querySelector('svg')).color,
      }));
      assert.equal(on.icon, 'rgb(255, 255, 255)', 'the icon of a pressed button is not white (К4)');
      const [r, g, b] = on.bg.match(/\d+/g).map(Number);
      assert.ok(r < 40 && g < 40 && b < 40, `the pressed button is not black: ${on.bg} (К4)`);

      const off = disabled.locator('#storybook-root button').first();
      assert.equal(await off.isDisabled(), true, 'the story Disabled shows a button that takes a click (К4)');
      assert.ok(Number.parseFloat(await off.evaluate((el) => getComputedStyle(el).opacity)) <= 0.5, 'a disabled button is not faded (К4)');
      await disabled.keyboard.press('Tab');
      assert.equal(await disabled.evaluate(() => document.activeElement === document.body), true, 'Tab reaches a disabled button (К4)');
    } finally {
      await Promise.all([tones, dot, pressed, disabled].map((p) => p.close()));
    }
  });

  test('К5: the five points in one white pill, „Задачи“ black with white text and aria-current="page"', async () => {
    const page = await open('components/NavPills', 'WithCurrent');
    try {
      const nav = page.getByRole('navigation', { name: 'Меню на фирмата' });
      assert.equal(await nav.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)', 'the menu is not one white pill (К5)');
      const points = await nav.locator(':scope > *').evaluateAll((els) =>
        els.map((el) => ({ text: el.textContent.trim(), top: el.getBoundingClientRect().top, current: el.getAttribute('aria-current'), bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color })),
      );
      assert.deepEqual(points.map((p) => p.text), ['Табло', 'Задачи', 'Документи', 'Продажби', 'Още'], 'the order of the points (К5)');
      assert.ok(points.every((p) => p.top === points[0].top), 'the points are not in one row (К5)');
      const current = points.filter((p) => p.current === 'page');
      assert.deepEqual(current.map((p) => p.text), ['Задачи'], 'the current point (К5)');
      assert.equal(current[0].color, 'rgb(255, 255, 255)', 'the text of the current point is not white (К5)');
      const [r, g, b] = current[0].bg.match(/\d+/g).map(Number);
      assert.ok(r < 40 && g < 40 && b < 40, `the current point is not black: ${current[0].bg} (К5)`);
    } finally {
      await page.close();
    }
  });

  test('К6: Tab goes through the points in order with a visible focus; Enter opens a link; Enter and Space work „Още“', async () => {
    const page = await open('components/NavPills', 'WithButton');
    try {
      const order = [];
      for (let i = 0; i < 5; i += 1) {
        await page.keyboard.press('Tab');
        order.push(await activeText(page));
        const focus = await focusIsVisible(page);
        assert.ok(focus.ok, `no visible focus on ${focus.what} (К6)`);
      }
      assert.deepEqual(order, ['Табло', 'Задачи', 'Документи', 'Продажби', 'Още'], 'Tab does not go through the points in order (К6)');
      const more = page.getByRole('button', { name: 'Още' });
      assert.equal(await more.getAttribute('aria-expanded'), 'false', '„Още“ has no aria-expanded (К6)');
      await page.keyboard.press('Enter');
      assert.equal(await more.getAttribute('aria-expanded'), 'true', 'Enter does not call the action of „Още“ (К6)');
      await page.keyboard.press('Space');
      assert.equal(await more.getAttribute('aria-expanded'), 'false', 'Space does not call the action of „Още“ (К6)');
      await page.getByRole('link', { name: 'Документи' }).focus();
      await page.keyboard.press('Enter');
      assert.equal(await hash(page), '#documents', 'Enter does not open the link of a point (К6)');
    } finally {
      await page.close();
    }
  });

  test('К7: at 375 px the pill scrolls inside itself, the page does not scroll sideways, the current point is in sight', async () => {
    const page = await open('components/NavPills', 'Narrow', PHONE);
    try {
      const nav = page.getByRole('navigation');
      const seen = await nav.evaluate((el) => ({ scrolls: el.scrollWidth > el.clientWidth, left: el.scrollLeft }));
      assert.ok(seen.scrolls, 'at 375 px the points fit, so the story does not show the scroll (К7)');
      assert.equal(await pageScrollsSideways(page), false, 'the page scrolls sideways at 375 px (К7)');
      const [pill, current] = await Promise.all([box(nav), box(page.locator('nav [aria-current="page"]'))]);
      assert.ok(current.left >= pill.left && current.right <= pill.right, `the current point is not in sight: ${JSON.stringify({ pill, current })} (К7)`);
    } finally {
      await page.close();
    }
  });

  test('К8: the eight dots are small rounded squares in eight different colours', async () => {
    const page = await open('components/FirmDot', 'Colors');
    try {
      const dots = await page.locator('#storybook-root [data-slot="firm-dot"]').evaluateAll((els) =>
        els.map((el) => ({ bg: getComputedStyle(el).backgroundColor, radius: Number.parseFloat(getComputedStyle(el).borderRadius), w: el.offsetWidth, h: el.offsetHeight, hidden: el.getAttribute('aria-hidden') })),
      );
      assert.equal(dots.length, 8, 'the story does not show eight dots (К8)');
      assert.equal(new Set(dots.map((d) => d.bg)).size, 8, 'the eight dots are not eight colours (К8)');
      assert.ok(dots.every((d) => d.w === 12 && d.h === 12 && d.radius > 0 && d.radius < 6 && d.hidden === 'true'), `not 12 px rounded squares hidden from a screen reader: ${JSON.stringify(dots)} (К8)`);
    } finally {
      await page.close();
    }
  });

  test('К9: FirmPill with a firm: the dot, the name, the arrow; „Всички фирми“ without the dot; Enter and Space call it', async () => {
    const page = await open('components/FirmPill', 'WithFirm');
    const all = await open('components/FirmPill', 'AllFirms');
    try {
      const pill = page.getByRole('button', { name: 'Фирма А ЕООД' });
      assert.equal(await pill.locator('[data-slot="firm-dot"]').count(), 1, 'no FirmDot in the pill (К9)');
      assert.equal(await pill.locator('svg').count(), 1, 'no arrow in the pill (К9)');
      assert.equal(await pill.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)', 'the pill is not white (К9)');
      assert.equal(await pill.getAttribute('aria-haspopup'), 'dialog'); // К9
      assert.equal(await pill.getAttribute('aria-expanded'), 'false'); // К9
      await page.keyboard.press('Tab');
      assert.equal(await activeText(page), 'Фирма А ЕООД', 'Tab does not reach the pill (К9)');
      const focus = await focusIsVisible(page);
      assert.ok(focus.ok, `no visible focus on ${focus.what} (К9, К14)`);
      await page.keyboard.press('Enter');
      assert.equal(await pill.getAttribute('aria-expanded'), 'true', 'Enter does not call the action of the pill (К9)');
      await page.keyboard.press('Space');
      assert.equal(await pill.getAttribute('aria-expanded'), 'false', 'Space does not call the action of the pill (К9)');

      const allPill = all.getByRole('button', { name: 'Всички фирми' });
      assert.equal(await allPill.locator('[data-slot="firm-dot"]').count(), 0, '„Всички фирми“ has a square (К9)');
    } finally {
      await page.close();
      await all.close();
    }
  });

  test('К10: a long name is cut with „…“ on one line, read whole and shown whole on hover', async () => {
    const page = await open('components/FirmPill', 'LongName');
    try {
      const pill = page.getByRole('button', { name: LONG });
      assert.equal(await pill.count(), 1, 'the screen reader does not read the whole name (К10)');
      const seen = await pill.evaluate((el, full) => {
        const name = [...el.querySelectorAll('span')].find((s) => s.textContent === full);
        const cs = getComputedStyle(name);
        return { cut: name.scrollWidth > name.clientWidth, overflow: cs.textOverflow, wrap: cs.whiteSpace, height: el.offsetHeight, title: el.getAttribute('title') };
      }, LONG);
      assert.ok(seen.cut, 'the long name is not cut in the story (К10)');
      assert.equal(seen.overflow, 'ellipsis', 'the cut is not „…“ (К10)');
      assert.equal(seen.wrap, 'nowrap', 'the name is not on one line (К10)');
      assert.equal(seen.height, 40, 'the pill grew to more than one line (К10)');
      assert.equal(seen.title, LONG, 'the whole name is not shown on hover (К10)');
    } finally {
      await page.close();
    }
  });

  test('К11: a big title, the muted line under it, the button to the right at the height of the title, one h1', async () => {
    const page = await open('components/PageHeader', 'WithAction');
    try {
      assert.equal(await page.locator('#storybook-root h1').count(), 1, 'the title is not the only h1 (К11)');
      const title = page.getByRole('heading', { level: 1, name: 'Табло' });
      const line = page.getByText('Всички фирми', { exact: true });
      const button = page.getByRole('button', { name: 'Добави клиент' });
      const [t, l, b] = await Promise.all([box(title), box(line), box(button)]);
      const [titleSize, titleColor, lineColor] = await Promise.all([
        title.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize)),
        title.evaluate((el) => getComputedStyle(el).color),
        line.evaluate((el) => getComputedStyle(el).color),
      ]);
      assert.ok(titleSize >= 30, `the title is not big: ${titleSize}px (К11)`);
      assert.ok(l.top >= t.bottom, 'the line is not under the title (К11)');
      assert.notEqual(lineColor, titleColor, 'the line is not muted (К11)');
      assert.ok(b.left > Math.max(t.right, l.right), 'the button is not to the right of the title (К11)');
      assert.ok(b.top < t.bottom && b.bottom > t.top, `the button is not at the height of the title: ${JSON.stringify({ t, b })} (К11)`);
    } finally {
      await page.close();
    }
  });

  test('К12: the link back „Табло“ is above the title, with an arrow to the left, and Enter opens it; alone, only the title', async () => {
    const page = await open('components/PageHeader', 'Full');
    const alone = await open('components/PageHeader', 'TitleOnly');
    try {
      const back = page.getByRole('link', { name: 'Табло' });
      const [link, arrow, title] = await Promise.all([box(back), box(back.locator('svg')), box(page.locator('#storybook-root h1'))]);
      assert.ok(link.bottom <= title.top, 'the link back is not above the title (К12)');
      assert.ok(arrow.right <= link.right && arrow.left <= link.left + 1, 'the arrow is not on the left of the link (К12)');
      await page.keyboard.press('Tab');
      assert.equal(await activeText(page), 'Табло', 'Tab does not reach the link back first (К12)');
      await page.keyboard.press('Enter');
      assert.equal(await hash(page), '#dashboard', 'Enter does not open the link back (К12)');

      const root = alone.locator('#storybook-root');
      assert.equal(await root.locator('h1').count(), 1, 'the header has no title or more than one (К12)');
      assert.equal(await root.locator('a, p, button, svg').count(), 0, 'the header without a link and a line shows more than the title (К12)');
    } finally {
      await page.close();
      await alone.close();
    }
  });

  test('К13: under 768 px the actions go under the title and the page does not scroll sideways; at 768 px they are to the right', async () => {
    for (const viewport of [PHONE, { width: 767, height: 800 }]) {
      const page = await open('components/PageHeader', 'Narrow', viewport);
      try {
        const [title, actions] = await Promise.all([box(page.locator('#storybook-root h1')), box(page.getByRole('button').last())]);
        assert.ok(actions.top >= title.bottom, `at ${viewport.width} px the actions are not under the title (К13)`);
        assert.equal(await pageScrollsSideways(page), false, `the page scrolls sideways at ${viewport.width} px (К13)`);
      } finally {
        await page.close();
      }
    }
    const wide = await open('components/PageHeader', 'Narrow', { width: 768, height: 800 });
    try {
      const [title, actions] = await Promise.all([box(wide.locator('#storybook-root h1')), box(wide.getByRole('button').last())]);
      assert.ok(actions.top < title.bottom && actions.left > title.left, 'at 768 px the actions are not to the right of the title (К13)');
    } finally {
      await wide.close();
    }
  });

  test('К14: in every story, with the keyboard only, the focus shows on everything that takes a click, and axe finds nothing serious or critical', async () => {
    const problems = [];
    for (const [title, names] of Object.entries(STORIES)) {
      for (const name of names) {
        const viewport = NARROW.has(`${title}:${name}`) ? PHONE : WIDE;
        const page = await open(title, name, viewport);
        try {
          problems.push(...(await keyboardAndAxeProblems(page, `${title} › ${name}`)));
        } finally {
          await page.close();
        }
      }
    }
    assert.deepEqual(problems, []); // К14
  });
});
