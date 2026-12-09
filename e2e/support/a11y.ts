// ADR-001 §16 and §17 in a real browser: axe, the visible focus, the label of the focused field and the page that must
// not scroll sideways at 375 px. Shared by the scenarios of the screens (INV-210, INV-211).
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

// The orange buttons inside `scope` (the main of a page, a dialog), by their texts: the colour of the main action is
// the token `primary` of the theme, and a screen has one such button (the rules of the flow sketches).
export async function orangeButtons(scope: Locator): Promise<string[]> {
  return scope.locator('[data-slot="button"]').evaluateAll((all) => {
    const probe = document.createElement('div');
    probe.className = 'bg-primary';
    document.body.append(probe);
    const orange = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return all.filter((b) => getComputedStyle(b).backgroundColor === orange).map((b) => (b.textContent ?? '').trim());
  });
}

// ADR-001 §16: "axe ... в Playwright; CI спира при нарушение serious или critical".
export async function seriousOrCritical(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')})`);
}

// ADR-001 §16 "Фокусът се вижда": the element with the focus matches :focus-visible and looks different from itself
// without the focus (its outline, ring or edge). The browser tests over the stories have the same check, over the same
// properties, in e2e/support/storybook.mjs (focusIsVisible).
export async function focusIsVisible(page: Page): Promise<{ ok: boolean; what: string }> {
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

// The label of the focused field, or the name of the focused button or link.
export async function focusedLabel(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement)) return '';
    const id = el.getAttribute('id');
    const label = (id === null ? null : document.querySelector(`label[for="${id}"]`)) ?? el.closest('label');
    return (label?.textContent ?? el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
  });
}

// ADR-001 §17: "Страницата не се превърта хоризонтално при 375 px ширина".
export async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}
