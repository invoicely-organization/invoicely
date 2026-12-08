// @vitest-environment jsdom
// INV-214 К10: the small label over a group (reports/prototype-design-diff.md, section 6.5 „SectionLabel“; HTML
// prototype `.group-h`, line 206, `.sec-h`, line 488, and `.agenda h3`, `.agenda h3.hot`, lines 591–592;
// A1-tablo.png „ДНЕС · ВТ 10.11“, „ПО-КЪСНО“, D1-dokumenti.png). The colours and the capitals are measured again in a
// browser, in e2e/data-components-browser.test.mjs.
// К10: "Когато покажа `SectionLabel` с „По-късно“, тогава виждам малък надпис с главни букви и разредени букви,
// приглушен. Вариантът „акцент“ („днес · пн 30.11“) е в оранжевия цвят за текст (`text-primary-text`). Текстът в кода
// остава както е подаден; главните букви идват от стила."
//
// Contract this test assumes: `SectionLabel` from components/section-label.tsx with `variant` ('default' or 'accent')
// and `asChild` (the label is its one child, e.g. an <h3>, as the prototype's group labels are headings).
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { SectionLabel } from './section-label';

afterEach(cleanup);

const classesOf = (el: Element | null | undefined) => (el ? [...el.classList] : []);

describe('SectionLabel', () => {
  test('К10: „По-късно“ is a small, muted label in capitals with wide letters; the text stays as given', () => {
    const { container } = render(<SectionLabel>По-късно</SectionLabel>);
    const label = container.firstElementChild;
    // The text is not changed in the code: the capitals come from the style.
    expect(label?.textContent).toBe('По-късно');
    expect(classesOf(label)).toEqual(
      expect.arrayContaining(['uppercase', 'tracking-label', 'text-xs', 'font-semibold', 'text-muted-foreground', 'font-sans']),
    );
    expect(classesOf(label)).not.toContain('text-primary-text');
  });

  test('К10: the accent „днес · пн 30.11“ is in the orange colour for text (text-primary-text)', () => {
    render(<SectionLabel variant="accent">днес · пн 30.11</SectionLabel>);
    const label = screen.getByText('днес · пн 30.11');
    expect(classesOf(label)).toEqual(expect.arrayContaining(['uppercase', 'tracking-label', 'text-primary-text']));
    expect(classesOf(label)).not.toContain('text-muted-foreground');
  });

  test('К10: as a heading (asChild) it keeps the look and the text, and is read as a heading', () => {
    render(
      <SectionLabel asChild>
        <h3>По-късно</h3>
      </SectionLabel>,
    );
    const heading = screen.getByRole('heading', { level: 3, name: 'По-късно' });
    expect(heading.textContent).toBe('По-късно');
    // The headings of the theme are in the font of the titles; this one stays in the font of the text.
    expect(classesOf(heading)).toEqual(expect.arrayContaining(['uppercase', 'tracking-label', 'text-muted-foreground', 'font-sans']));
  });
});
