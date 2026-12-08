// @vitest-environment jsdom
// INV-214 К1–К4: the KPI tile (reports/prototype-design-diff.md, section 3 „KPI плочка“, „„Гореща“ KPI плочка“; HTML
// prototype `.kpis`, `.kpi`, `.kpi.hot`, lines 161–176; A1-tablo.png, A1-tablo--filtar-chakat-men.png). The sizes, the
// colours, the contrast, the real Tab, Enter and Space and the widths of 375 and 767 px are measured again in a browser,
// in e2e/data-components-browser.test.mjs.
// К1: "Когато покажа `KpiTile` с надпис „Спешно“, число „4“ и ред „от 300 фирми“, тогава виждам бяла плочка със
// заоблени ъгли: надписът е малък и приглушен, числото е голямо (`text-kpi`) с цифри с еднаква ширина, редът е малък и
// приглушен. Без ред под числото плочката показва само надписа и числото."
// К2: "Когато `KpiTile` е вариант „гореща“, тогава фонът е оранжевата преливка (`bg-hot`), а надписът, числото и редът
// са бели. Контрастът на белия текст е поне 4,5:1."
// К3: "Когато `KpiTile` получи действие, тогава цялата плочка е бутон: стига се с Tab, Enter и интервал викат
// действието, фокусът се вижда. Когато е „избрана“, тогава има черен контур и `aria-pressed="true"`; неизбраната има
// `aria-pressed="false"`. Без действие плочката не е бутон и не се стига с Tab."
// К4: "Когато три плочки са една до друга, тогава са еднакво високи и широки. Под 768 px се нареждат една под друга и
// страницата не се превърта настрани."
//
// Contract this test assumes: `KpiTile` from components/kpi-tile.tsx with `label`, `value`, `description` (the line
// under the number), `variant` ('default' or 'hot'), `onClick` (makes the whole tile a button) and `pressed`; `KpiTiles`
// is the row of tiles (a <section> that takes the props of one, e.g. aria-label).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { KpiTile, KpiTiles } from './kpi-tile';

afterEach(cleanup);

const classesOf = (el: Element | null | undefined) => (el ? [...el.classList] : []);

describe('KpiTile', () => {
  test('К1: a white tile with round corners: the small muted label, the big number in even digits, the small muted line', () => {
    const { container } = render(<KpiTile label="Спешно" value="4" description="от 300 фирми" />);
    const tile = container.firstElementChild;
    expect(classesOf(tile)).toEqual(expect.arrayContaining(['bg-card', 'rounded-3xl', 'text-foreground']));
    expect(tile?.textContent).toBe('Спешно4от 300 фирми');

    const label = screen.getByText('Спешно');
    expect(classesOf(label)).toEqual(expect.arrayContaining(['text-sm', 'text-muted-foreground']));
    const value = screen.getByText('4');
    expect(classesOf(value)).toEqual(expect.arrayContaining(['text-kpi', 'tabular-nums', 'font-display', 'font-bold']));
    const line = screen.getByText('от 300 фирми');
    expect(classesOf(line)).toEqual(expect.arrayContaining(['text-xs', 'text-muted-foreground']));
    // Top to bottom: the label, the number, the line.
    expect(label.compareDocumentPosition(value)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(value.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test('К1: without a line under the number the tile shows only the label and the number', () => {
    const { container } = render(<KpiTile label="Спешно" value="4" />);
    const tile = container.firstElementChild;
    expect(tile?.textContent).toBe('Спешно4');
    expect(tile?.children).toHaveLength(2);
  });

  test('К1: the tile shows the number as given: it does not count or format', () => {
    render(<KpiTile label="ДДС за внасяне" value="12 480,00 €" description="до 16.11" />);
    expect(screen.getByText('12 480,00 €')).toBeTruthy();
  });

  test('К2: the hot tile is the orange gradient (bg-hot) and its label, number and line are white', () => {
    const { container } = render(<KpiTile variant="hot" label="Чакат мен" value="50" description="AI свърши своето, ти потвърждаваш" />);
    const tile = container.firstElementChild;
    expect(classesOf(tile)).toEqual(expect.arrayContaining(['bg-hot', 'text-primary-foreground']));
    expect(classesOf(tile)).not.toContain('bg-card');
    for (const text of ['Чакат мен', 'AI свърши своето, ти потвърждаваш']) {
      const part = classesOf(screen.getByText(text));
      expect(part).toContain('text-primary-foreground');
      expect(part).not.toContain('text-muted-foreground');
    }
    // The number takes the colour of the tile.
    expect(classesOf(screen.getByText('50'))).not.toContain('text-muted-foreground');
  });

  test('К3: with an action the whole tile is one button; Enter and Space call it; the focus ring shows', () => {
    const onClick = vi.fn();
    render(<KpiTile label="Чакат мен" value="50" description="за потвърждение" onClick={onClick} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    const [button] = buttons;
    expect(button?.getAttribute('type')).toBe('button');
    expect(button?.textContent).toBe('Чакат мен50за потвърждение');
    expect(button?.tabIndex).toBe(0);
    expect(classesOf(button)).toEqual(expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-ring', 'text-left']));
    // A native <button>: the browser turns Enter and Space into a click (measured with the real keys in the browser test).
    if (button) fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  test('К3: chosen, it has the black outline and aria-pressed="true"; not chosen, aria-pressed="false"', () => {
    render(
      <div>
        <KpiTile label="Уредени" value="238" onClick={() => undefined} pressed />
        <KpiTile label="С проблем" value="12" onClick={() => undefined} pressed={false} />
        <KpiTile label="Спешно" value="4" onClick={() => undefined} />
      </div>,
    );
    const chosen = screen.getByRole('button', { name: /Уредени/ });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(classesOf(chosen)).toContain('inset-shadow-line-pressed');
    expect(classesOf(chosen)).not.toContain('inset-shadow-primary-foreground');
    for (const name of [/С проблем/, /Спешно/]) {
      const other = screen.getByRole('button', { name });
      expect(other.getAttribute('aria-pressed')).toBe('false');
      expect(classesOf(other)).not.toContain('inset-shadow-line-pressed');
    }
  });

  // The prototype draws the outline of the chosen hot tile in its white text (HTML `button.kpi.hot[aria-pressed="true"]`,
  // line 174; A1-tablo--filtar-chakat-men.png): the same 2 px line, white on the orange.
  test('К3: the chosen hot tile has the same 2 px outline, in the white of its text', () => {
    render(<KpiTile variant="hot" label="Чакат мен" value="50" onClick={() => undefined} pressed />);
    const chosen = screen.getByRole('button', { name: /Чакат мен/ });
    expect(chosen.getAttribute('aria-pressed')).toBe('true');
    expect(classesOf(chosen)).toEqual(expect.arrayContaining(['inset-shadow-line-pressed', 'inset-shadow-primary-foreground']));
  });

  test('К3: a tile without an action cannot be chosen: `pressed` without `onClick` does not compile', () => {
    // `pnpm typecheck` fails on this line if `pressed` is allowed alone: the directive then has no error to expect.
    // @ts-expect-error К3: only a tile that is a button can be chosen
    const chosenWithoutAction = <KpiTile label="Спешно" value="4" pressed />;
    expect(chosenWithoutAction).toBeTruthy();
  });

  test('К3: without an action the tile is not a button and Tab does not reach it', () => {
    const { container } = render(<KpiTile label="Спешно" value="4" description="от 300 фирми" />);
    expect(screen.queryByRole('button')).toBeNull();
    const tile = container.firstElementChild;
    expect(tile?.tagName).toBe('DIV');
    expect(tile?.hasAttribute('tabindex')).toBe(false);
    expect(tile?.hasAttribute('aria-pressed')).toBe(false);
    expect(container.querySelectorAll('a, button, [tabindex]')).toHaveLength(0);
  });
});

describe('KpiTiles', () => {
  test('К4: the row is one column under 768 px (md) and above it as many equal columns as tiles, in one row', () => {
    const { container } = render(
      <KpiTiles aria-label="Фирми по състояние">
        <KpiTile label="Уредени" value="238" description="от 300 фирми" />
        <KpiTile variant="hot" label="Чакат мен" value="50" description="AI свърши своето, ти потвърждаваш" />
        <KpiTile label="С проблем" value="12" description="сигнал от AI или въпрос" />
      </KpiTiles>,
    );
    const row = container.firstElementChild;
    expect(row?.tagName).toBe('SECTION');
    expect(row?.getAttribute('aria-label')).toBe('Фирми по състояние');
    const classes = classesOf(row);
    // A grid: the items of one row are stretched to the same height; auto-cols-fr gives every column the same width.
    expect(classes).toEqual(expect.arrayContaining(['grid', 'gap-stack', 'md:grid-flow-col', 'md:auto-cols-fr']));
    expect(classes).not.toContain('grid-flow-col');
    expect(classes.some((c) => /^grid-cols-/.test(c))).toBe(false);
    expect(row?.children).toHaveLength(3);
    // A tile never pushes its column wider than its share.
    for (const tile of row?.children ?? []) expect(classesOf(tile)).toContain('min-w-0');
  });
});
