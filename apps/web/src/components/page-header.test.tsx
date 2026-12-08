// @vitest-environment jsdom
// INV-213 К11, К12, К13: the start of every screen (reports/prototype-design-diff.md, section 2 „Заглавие на страница“;
// HTML prototype `.ph`, `.back`; A1-tablo.png, A2-mesecat--prazna-firma.png). The places on the screen, Enter on the
// link back and the narrow screen are measured again in a browser, in e2e/shell-components-browser.test.mjs.
// К11: "Когато покажа `PageHeader` със заглавие „Табло“, ред „Всички фирми“ и един бутон вдясно, тогава виждам голямо
// заглавие, под него приглушения ред, а бутонът е вдясно на височината на заглавието. Заглавието е единственият `h1`."
// К12: "Когато `PageHeader` получи връзка назад „Табло“, тогава над заглавието има малка връзка със стрелка наляво и
// текст „Табло“; Enter я отваря. Без връзка назад и без ред под заглавието компонентът показва само заглавието."
// К13: "Когато екранът е по-тесен от 768 px, тогава действията на `PageHeader` минават под заглавието и страницата не се
// превърта настрани."
//
// Contract this test assumes: `PageHeader` from components/page-header.tsx with `title`, `description` (the muted line),
// `back` (the link back: one element that renders an <a>, a router Link in the app) and `actions`.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Button } from './button';
import { PageHeader } from './page-header';

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList];

describe('PageHeader', () => {
  test('К11: a big title, the muted line under it and the button to the right; the title is the only h1', () => {
    const { container } = render(
      <PageHeader title="Табло" description="Всички фирми" actions={<Button variant="outline">Добави клиент</Button>} />,
    );
    const headings = screen.getAllByRole('heading');
    expect(headings).toHaveLength(1);
    const [title] = headings;
    expect(title?.tagName).toBe('H1');
    expect(title?.textContent).toBe('Табло');
    expect(classesOf(title ?? container)).toEqual(expect.arrayContaining(['text-display', 'font-bold']));
    const line = screen.getByText('Всички фирми');
    expect(classesOf(line)).toContain('text-muted-foreground');
    // The line comes after the title, in the same column.
    expect(title?.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(line.parentElement).toBe(title?.parentElement);
    // The button is outside that column, after it: on a wide screen the row puts it on the right, at the bottom of the
    // title block (the prototype's `align-items: flex-end`).
    const button = screen.getByRole('button', { name: 'Добави клиент' });
    expect(title?.parentElement?.contains(button)).toBe(false);
    const header = container.firstElementChild;
    expect(classesOf(header ?? container)).toEqual(expect.arrayContaining(['md:flex-row', 'md:items-end', 'md:justify-between']));
  });

  test('К12: the link back „Табло“ is a small link with an arrow to the left, above the title', () => {
    render(<PageHeader title="Добави фирма" back={<a href="#dashboard">Табло</a>} />);
    const back = screen.getByRole('link', { name: 'Табло' });
    expect(back.getAttribute('href')).toBe('#dashboard');
    expect(classesOf(back)).toEqual(expect.arrayContaining(['text-sm', 'text-muted-foreground']));
    const arrow = back.firstElementChild;
    expect(arrow?.tagName.toLowerCase()).toBe('svg');
    expect(arrow?.getAttribute('aria-hidden')).toBe('true');
    expect(back.compareDocumentPosition(screen.getByRole('heading', { level: 1 }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(back.tabIndex).toBe(0);
    expect(classesOf(back)).toEqual(expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-ring']));
  });

  test('К12: without a link back and without a line, only the title is shown', () => {
    const { container } = render(<PageHeader title="Табло" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelectorAll('p, a, svg, button')).toHaveLength(0);
    expect(container.textContent).toBe('Табло');
  });

  test('К13: under 768 px (md) the parts stand in a column, so the actions go under the title', () => {
    const { container } = render(
      <PageHeader title="Табло" description="Всички фирми" actions={<Button variant="outline">Добави клиент</Button>} />,
    );
    const header = container.firstElementChild;
    const classes = classesOf(header ?? container);
    expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-col', 'md:flex-row']));
    expect(classes).not.toContain('flex-row');
    // The title may break inside a long word instead of pushing the page sideways.
    expect(classesOf(screen.getByRole('heading', { level: 1 }))).toContain('wrap-break-word');
    expect(classesOf(screen.getByRole('heading', { level: 1 }).parentElement ?? container)).toContain('min-w-0');
  });
});
