// @vitest-environment jsdom
// INV-213 К5, К6, К7: the menu as a row of pills (prototype invoicly-ui src/app/shell/Header.tsx `.nav`, navItems.ts).
// The real Tab, Enter and Space, and the narrow screen of 375 px are tested again in a browser, in
// e2e/shell-components-browser.test.mjs (jsdom has no layout, so the scroll of К7 is measured only there).
// К5: "Когато `NavPills` получи точките „Табло“, „Задачи“, „Документи“, „Продажби“, „Още“ и текуща „Задачи“, тогава ги
// виждам в този ред в едно бяло хапче; „Задачи“ е черно хапче с бял текст и има `aria-current="page"`. Менюто е `nav` с
// име („Меню на фирмата“), което идва отвън."
// К6: "Когато точка е връзка, тогава Enter я отваря. Когато точка е бутон (както „Още“), тогава Enter и интервал викат
// действието ѝ, а тя носи `aria-expanded`. С Tab минавам точките по ред и фокусът се вижда на всяка."
// К7: "Когато мястото е по-тясно от точките (375 px), тогава хапчето се плъзга настрани вътре в себе си, а страницата не
// се превърта настрани. Текущата точка се вижда, без да плъзгам."
//
// Contract this test assumes: `NavPills` (the <nav>, `label` is its name) and `NavPill` (one point) from
// components/nav-pills.tsx. A point is a <button> by default (`expanded` gives aria-expanded); with `asChild` its one
// child (a router Link, here an <a>) is the point. `current` marks the point of the open screen.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { NavPill, NavPills } from './nav-pills';

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList];
const POINTS = ['Табло', 'Задачи', 'Документи', 'Продажби'] as const;

function Menu(props: { readonly current: string; readonly onMore?: () => void; readonly moreOpen?: boolean }) {
  return (
    <NavPills label="Меню на фирмата">
      {POINTS.map((point) => (
        <NavPill key={point} asChild current={point === props.current}>
          <a href={`#${point}`}>{point}</a>
        </NavPill>
      ))}
      <NavPill expanded={props.moreOpen ?? false} onClick={props.onMore}>
        Още
      </NavPill>
    </NavPills>
  );
}

describe('NavPills', () => {
  test('К5: the points in their order, in one white pill, inside a nav named from outside', () => {
    render(<Menu current="Задачи" />);
    const nav = screen.getByRole('navigation', { name: 'Меню на фирмата' });
    expect(classesOf(nav)).toEqual(expect.arrayContaining(['bg-card', 'rounded-full']));
    const points = [...nav.children].map((el) => el.textContent);
    expect(points).toEqual(['Табло', 'Задачи', 'Документи', 'Продажби', 'Още']);
  });

  test('К5: the current point „Задачи“ is a black pill with white text and aria-current="page"; the others are not', () => {
    render(<Menu current="Задачи" />);
    const nav = screen.getByRole('navigation', { name: 'Меню на фирмата' });
    const current = within(nav).getByRole('link', { name: 'Задачи' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(classesOf(current)).toEqual(expect.arrayContaining(['bg-inverse', 'text-inverse-foreground', 'rounded-full']));
    for (const name of ['Табло', 'Документи', 'Продажби']) {
      const other = within(nav).getByRole('link', { name });
      expect(other.hasAttribute('aria-current')).toBe(false);
      expect(classesOf(other)).not.toContain('bg-inverse');
    }
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  test('К6: a point that is a link keeps its address, so Enter opens it', () => {
    render(<Menu current="Задачи" />);
    expect(screen.getByRole('link', { name: 'Документи' }).getAttribute('href')).toBe('#Документи');
  });

  test('К6: a point that is a button („Още“) is a <button type="button"> with aria-expanded and calls its action', () => {
    const onMore = vi.fn();
    render(<Menu current="Задачи" onMore={onMore} />);
    const more = screen.getByRole('button', { name: 'Още' });
    expect(more.getAttribute('type')).toBe('button');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(onMore).toHaveBeenCalledTimes(1);
    cleanup();
    render(<Menu current="Задачи" moreOpen />);
    expect(screen.getByRole('button', { name: 'Още' }).getAttribute('aria-expanded')).toBe('true');
  });

  test('К6: every point is reached by Tab, in the order of the menu, with the focus ring of the theme', () => {
    render(<Menu current="Задачи" />);
    const nav = screen.getByRole('navigation', { name: 'Меню на фирмата' });
    const points = [...nav.children] as HTMLElement[];
    for (const point of points) {
      expect(point.tabIndex).toBe(0);
      expect(classesOf(point)).toEqual(expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-ring']));
    }
    expect(nav.querySelector('[tabindex]:not([tabindex="0"])')).toBeNull();
  });

  test('К7: the pill scrolls sideways inside itself and is never wider than its place', () => {
    render(<Menu current="Продажби" />);
    const nav = screen.getByRole('navigation', { name: 'Меню на фирмата' });
    expect(classesOf(nav)).toEqual(expect.arrayContaining(['overflow-x-auto', 'max-w-full']));
    for (const point of [...nav.children]) {
      // A point keeps its width and its one line: the pill scrolls instead of squeezing the points.
      expect(classesOf(point)).toEqual(expect.arrayContaining(['shrink-0', 'whitespace-nowrap']));
    }
  });
});
