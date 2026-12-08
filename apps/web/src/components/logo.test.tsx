// @vitest-environment jsdom
// INV-213 К1, К2: the logo of the top part (prototype invoicly-ui src/ui/Logo, HTML `.logo` and `.mark`). The real Tab,
// the visible focus and Enter in a browser are tested again in e2e/shell-components-browser.test.mjs.
// К1: "бяло хапче с два застъпени квадрата (оранжев отзад горе вляво, черен отпред долу вдясно) и текст „Invoicely“.
// Квадратите са украса и екранният четец чете само „Invoicely“."
// К2: "Когато `Logo` получи адрес, тогава е връзка: стига се с Tab, фокусът се вижда и Enter я отваря. Без адрес е
// обикновен текст и не се стига с Tab. Вариантът „сбит“ е с по-малък текст и по-тесен отстъп."
//
// Contract this test assumes: `Logo` from components/logo.tsx; the name comes from outside as its children (the
// components have no texts of their own); `asChild` makes the one child element (a router Link, here an <a>) the logo,
// with the mark inside it; `compact` is the small variant.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { Logo } from './logo';

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList];

describe('Logo', () => {
  test('К1: a white pill with two squares, the orange one behind on the top left, the black one in front on the bottom right', () => {
    const { container } = render(<Logo>Invoicely</Logo>);
    const logo = container.firstElementChild;
    expect(logo).not.toBeNull();
    if (logo === null) return;
    expect(classesOf(logo)).toEqual(expect.arrayContaining(['bg-card', 'rounded-full']));
    expect(logo.textContent).toBe('Invoicely');
    const mark = logo.querySelector('[aria-hidden="true"]');
    expect(mark).not.toBeNull();
    const squares = mark === null ? [] : [...mark.children];
    expect(squares).toHaveLength(2);
    const [behind, front] = squares;
    // The later square is painted over the earlier one: the black one is in front.
    expect(classesOf(behind ?? logo)).toEqual(expect.arrayContaining(['bg-brand', 'top-0', 'left-0']));
    expect(classesOf(front ?? logo)).toEqual(expect.arrayContaining(['bg-inverse', 'right-0', 'bottom-0']));
  });

  test('К1: the squares are decoration, so a screen reader reads only „Invoicely“', () => {
    render(
      <Logo asChild>
        <a href="#dashboard">Invoicely</a>
      </Logo>,
    );
    expect(screen.getByRole('link').getAttribute('aria-hidden')).toBeNull();
    expect(screen.getByRole('link', { name: 'Invoicely' })).toBeTruthy();
    expect(screen.getByRole('link').querySelector('[aria-hidden="true"]')?.textContent).toBe('');
  });

  test('К2: with an address it is a link that Tab reaches, with the visible focus ring of the theme', () => {
    render(
      <Logo asChild>
        <a href="#dashboard">Invoicely</a>
      </Logo>,
    );
    const link = screen.getByRole('link', { name: 'Invoicely' });
    expect(link.getAttribute('href')).toBe('#dashboard');
    expect(link.tabIndex).toBe(0);
    // The mark is inside the link, so the whole pill is the link.
    expect(link.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(classesOf(link)).toEqual(expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-ring']));
    link.focus();
    expect(document.activeElement).toBe(link);
  });

  test('К2: without an address it is plain text: no link, no button, Tab does not reach it', () => {
    const { container } = render(<Logo>Invoicely</Logo>);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('a, button, [tabindex]')).toBeNull();
    expect(container.firstElementChild?.tagName).toBe('SPAN');
  });

  test('К2: the compact variant has a smaller text and a narrower padding', () => {
    const { container } = render(
      <div>
        <Logo>Invoicely</Logo>
        <Logo compact>Invoicely</Logo>
      </div>,
    );
    const [normal, compact] = [...(container.firstElementChild?.children ?? [])];
    const normalClasses = normal === undefined ? [] : classesOf(normal);
    const compactClasses = compact === undefined ? [] : classesOf(compact);
    expect(normalClasses).toEqual(expect.arrayContaining(['text-lg', 'pr-4.5', 'pl-2.5']));
    expect(compactClasses).toEqual(expect.arrayContaining(['text-base', 'pr-3.5', 'pl-2']));
    expect(compactClasses).not.toContain('text-lg');
  });
});
