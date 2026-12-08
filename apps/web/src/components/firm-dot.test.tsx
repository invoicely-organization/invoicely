// @vitest-environment jsdom
// INV-213 К8, К16: the coloured square of a firm (prototype invoicly-ui src/ui/FirmDot, app/shell/firmColor.ts).
// К8: "Когато покажа `FirmDot` за „Фирма А ЕООД“, тогава виждам цветно квадратче със заоблени ъгли в един от осемте
// цвята на фирмите. Същото име дава винаги същия цвят; осемте цвята се срещат. Квадратчето е украса (`aria-hidden`)."
// К16: "Цветът на `FirmDot` е клас `bg-firm-1` … `bg-firm-8`."
// Agent notes: "цветът се смята от името на фирмата, както в `firmColor.ts` на прототипа (сбор от кодовете на знаците по
// модул 8)".
//
// Contract this test assumes: `FirmDot` (prop `name`, the firm's name) and `firmColorClass(name)` from
// components/firm-dot.tsx.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { FirmDot, firmColorClass } from './firm-dot';

afterEach(cleanup);

const FIRM_CLASSES = ['bg-firm-1', 'bg-firm-2', 'bg-firm-3', 'bg-firm-4', 'bg-firm-5', 'bg-firm-6', 'bg-firm-7', 'bg-firm-8'];

// The prototype's rule written out here from its text (invoicely-knowledge, prototype/invoicly-ui/src/app/shell/
// firmColor.ts): the code points of the name, summed modulo 8, pick colour 1 … 8.
function prototypeColor(name: string): number {
  let sum = 0;
  for (const ch of name) sum = (sum + (ch.codePointAt(0) ?? 0)) % 8;
  return sum + 1;
}

// One name for each of the eight colours, in order (checked against prototypeColor below).
const EIGHT_FIRMS = [
  'Баланс Консулт ООД',
  'Фирма Б ООД',
  'Искър Енерджи АД',
  'Родопа Фудс ООД',
  'Странджа Мед ЕООД',
  'Фирма А ЕООД',
  'Орбит Студио ЕООД',
  'Бук Пак ООД',
];

describe('FirmDot', () => {
  test('К8: „Фирма А ЕООД“ is a small square with rounded corners in one of the eight colours of the firms', () => {
    const { container } = render(<FirmDot name="Фирма А ЕООД" />);
    const dot = container.firstElementChild;
    expect(dot).not.toBeNull();
    const classes = dot === null ? [] : [...dot.classList];
    expect(classes).toEqual(expect.arrayContaining(['size-3', 'rounded-xs']));
    expect(classes.filter((c) => FIRM_CLASSES.includes(c))).toEqual([`bg-firm-${String(prototypeColor('Фирма А ЕООД'))}`]);
  });

  test('К8: the square is decoration (aria-hidden) and has no text', () => {
    const { container } = render(<FirmDot name="Фирма А ЕООД" />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(container.textContent).toBe('');
  });

  test('К8: the same name always gives the same colour, the colour of the prototype rule', () => {
    for (const name of [...EIGHT_FIRMS, 'Много Дълго Име На Една Тестова Фирма За Проверка ЕООД', '']) {
      expect(firmColorClass(name)).toBe(firmColorClass(name));
      expect(firmColorClass(name)).toBe(`bg-firm-${String(prototypeColor(name))}`);
    }
  });

  test('К8: all eight colours come up', () => {
    expect(EIGHT_FIRMS.map(prototypeColor)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(EIGHT_FIRMS.map(firmColorClass)).toEqual(FIRM_CLASSES);
  });

  test('К16: the colour is one of the classes bg-firm-1 … bg-firm-8', () => {
    for (const name of EIGHT_FIRMS) {
      const { container } = render(<FirmDot name={name} />);
      const classes = [...(container.firstElementChild?.classList ?? [])];
      expect(classes.filter((c) => c.startsWith('bg-'))).toEqual([firmColorClass(name)]);
      cleanup();
    }
  });
});
