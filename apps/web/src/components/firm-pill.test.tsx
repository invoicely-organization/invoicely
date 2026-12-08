// @vitest-environment jsdom
// INV-213 К9, К10: the pill of the chosen firm (prototype invoicly-ui src/app/shell/Header.tsx `FirmPill`, HTML
// `.firm-pill`). The real Enter and Space, the cut with „…“ and the hover are tested again in a browser, in
// e2e/shell-components-browser.test.mjs.
// К9: "Когато `FirmPill` получи фирма „Фирма А ЕООД“, тогава виждам бяло хапче с `FirmDot`, името и стрелка надолу.
// Когато получи само текст „Всички фирми“, тогава квадратче няма. Хапчето е бутон: Enter и интервал викат действието
// му, носи `aria-haspopup` и `aria-expanded`."
// К10: "Когато името е по-дълго от мястото („Много Дълго Име На Една Тестова Фирма За Проверка ЕООД“), тогава се реже с
// „…“ на един ред, а цялото име се чете от екранния четец и се вижда при посочване."
//
// Contract this test assumes: `FirmPill` from components/firm-pill.tsx with `firmName` (the chosen firm, or null),
// `noFirmText` (the text without a firm, as „Всички фирми“), `expanded` and the props of a <button>.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { firmColorClass } from './firm-dot';
import { FirmPill } from './firm-pill';

afterEach(cleanup);

const classesOf = (el: Element) => [...el.classList];
const LONG = 'Много Дълго Име На Една Тестова Фирма За Проверка ЕООД';

describe('FirmPill', () => {
  test('К9: with the firm „Фирма А ЕООД“, a white pill with its FirmDot, the name and an arrow down', () => {
    render(<FirmPill firmName="Фирма А ЕООД" noFirmText="Всички фирми" expanded={false} />);
    const pill = screen.getByRole('button', { name: 'Фирма А ЕООД' });
    expect(classesOf(pill)).toEqual(expect.arrayContaining(['bg-card', 'rounded-full']));
    const [dot, name, arrow] = [...pill.children];
    expect(dot?.getAttribute('aria-hidden')).toBe('true');
    expect(classesOf(dot ?? pill)).toContain(firmColorClass('Фирма А ЕООД'));
    expect(name?.textContent).toBe('Фирма А ЕООД');
    expect(arrow?.tagName.toLowerCase()).toBe('svg');
    expect(arrow?.getAttribute('aria-hidden')).toBe('true');
    expect(pill.textContent).not.toContain('Всички фирми');
  });

  test('К9: with only the text „Всички фирми“, there is no square', () => {
    render(<FirmPill firmName={null} noFirmText="Всички фирми" expanded={false} />);
    const pill = screen.getByRole('button', { name: 'Всички фирми' });
    expect(pill.querySelector('[class*="bg-firm-"]')).toBeNull();
    expect(pill.querySelector('svg')).not.toBeNull();
  });

  test('К9: the pill is a button with aria-haspopup and aria-expanded, and a click calls its action', () => {
    const onClick = vi.fn();
    render(<FirmPill firmName="Фирма А ЕООД" noFirmText="Всички фирми" expanded={false} onClick={onClick} />);
    const pill = screen.getByRole('button', { name: 'Фирма А ЕООД' });
    expect(pill.tagName).toBe('BUTTON');
    expect(pill.getAttribute('type')).toBe('button');
    expect(pill.getAttribute('aria-haspopup')).toBe('dialog');
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(pill);
    expect(onClick).toHaveBeenCalledTimes(1);
    cleanup();
    render(<FirmPill firmName="Фирма А ЕООД" noFirmText="Всички фирми" expanded />);
    expect(screen.getByRole('button', { name: 'Фирма А ЕООД' }).getAttribute('aria-expanded')).toBe('true');
  });

  test('К10: a long name is cut with „…“ on one line, a screen reader reads it whole and the hover shows it whole', () => {
    render(<FirmPill firmName={LONG} noFirmText="Всички фирми" expanded={false} />);
    const pill = screen.getByRole('button', { name: LONG });
    // The pill has an end (the prototype's 320 px, max-w-80) and the name is cut inside it (truncate: one line, „…“).
    expect(classesOf(pill)).toEqual(expect.arrayContaining(['max-w-80', 'min-w-0']));
    const name = [...pill.querySelectorAll('span')].find((el) => el.textContent === LONG);
    expect(name).toBeDefined();
    expect(classesOf(name ?? pill)).toContain('truncate');
    expect(pill.getAttribute('title')).toBe(LONG);
  });
});
