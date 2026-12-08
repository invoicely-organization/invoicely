// @vitest-environment jsdom
// INV-214 К8, К9: the column of „label: value“ pairs (reports/prototype-design-diff.md, section 3 „Двойки „етикет:
// стойност““ and 6.6, item 11; HTML prototype `.kv`, lines 327–330, and `.g-kv` under 560 px, line 552;
// A0-dobavi-klient--eik-namerena.png, D2-dokument.png). The column and the narrow screen are measured again in a
// browser, in e2e/data-components-browser.test.mjs.
// К8: "Когато покажа `KeyValueList` с „Фирма: Фирма Г ЕООД“, „Адрес: ул. Тестова 1, 1000 София“ и „ДДС: регистрирана
// по ЗДДС“, тогава виждам три реда: етикетът е приглушен, в колона с еднаква ширина, стойността е до него. В HTML е
// списък с описания (`dl`, `dt`, `dd`), за да го чете екранният четец като двойки."
// К9: "Когато стойност в `KeyValueList` липсва, тогава на нейно място стои тире „—“. Когато екранът е по-тесен от
// 768 px, тогава стойността минава под етикета."
//
// Contract this test assumes: `KeyValueList` (the <dl>) and `KeyValue` (one pair: `label` and the value as children)
// from components/key-value-list.tsx.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { KeyValue, KeyValueList } from './key-value-list';

afterEach(cleanup);

const classesOf = (el: Element | null | undefined) => (el ? [...el.classList] : []);

const PAIRS = [
  ['Фирма', 'Фирма Г ЕООД'],
  ['Адрес', 'ул. Тестова 1, 1000 София'],
  ['ДДС', 'регистрирана по ЗДДС'],
] as const;

function Three() {
  return (
    <KeyValueList>
      {PAIRS.map(([label, value]) => (
        <KeyValue key={label} label={label}>
          {value}
        </KeyValue>
      ))}
    </KeyValueList>
  );
}

describe('KeyValueList', () => {
  test('К8: three rows in a description list: <dl>, and in each pair a <dt> with the label and a <dd> with the value', () => {
    const { container } = render(<Three />);
    const list = container.firstElementChild;
    expect(list?.tagName).toBe('DL');
    const rows = [...(list?.children ?? [])];
    expect(rows).toHaveLength(3);
    rows.forEach((row, i) => {
      // A <div> that groups one <dt> and its <dd> is allowed inside a <dl> (HTML, „The dl element“).
      expect(row.tagName).toBe('DIV');
      expect([...row.children].map((el) => el.tagName)).toEqual(['DT', 'DD']);
      expect(row.children[0]?.textContent).toBe(PAIRS[i]?.[0]);
      expect(row.children[1]?.textContent).toBe(PAIRS[i]?.[1]);
    });
    // A screen reader reads them as terms and their definitions.
    expect(screen.getAllByRole('term').map((el) => el.textContent)).toEqual(['Фирма', 'Адрес', 'ДДС']);
    expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual(PAIRS.map(([, value]) => value));
  });

  test('К8: the label is muted, in a column of one width (a step of the scale), and the value stands next to it', () => {
    render(<Three />);
    for (const term of screen.getAllByRole('term')) {
      const classes = classesOf(term);
      expect(classes).toEqual(expect.arrayContaining(['text-sm', 'text-muted-foreground', 'md:w-30', 'md:shrink-0']));
    }
    for (const value of screen.getAllByRole('definition')) {
      expect(classesOf(value)).toEqual(expect.arrayContaining(['min-w-0', 'wrap-break-word']));
      expect(classesOf(value)).not.toContain('text-muted-foreground');
      // Side by side from 768 px (md) on.
      expect(classesOf(value.parentElement)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'md:flex-row']));
    }
  });

  test('К9: a missing value shows the dash „—“ in its place', () => {
    render(
      <KeyValueList>
        <KeyValue label="Фирма">Фирма Г ЕООД</KeyValue>
        <KeyValue label="Управител">{null}</KeyValue>
        <KeyValue label="Адрес" />
        <KeyValue label="ДДС">{''}</KeyValue>
      </KeyValueList>,
    );
    expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual(['Фирма Г ЕООД', '—', '—', '—']);
  });

  test('К9: a value that is the number 0 is shown, not replaced by the dash', () => {
    render(
      <KeyValueList>
        <KeyValue label="Служители">{0}</KeyValue>
      </KeyValueList>,
    );
    expect(screen.getByRole('definition').textContent).toBe('0');
  });

  test('К9: under 768 px (md) the value goes under its label', () => {
    render(<Three />);
    for (const value of screen.getAllByRole('definition')) {
      const row = classesOf(value.parentElement);
      expect(row).toEqual(expect.arrayContaining(['flex-col', 'md:flex-row']));
      expect(row).not.toContain('flex-row');
    }
  });
});
