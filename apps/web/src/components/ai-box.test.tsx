// @vitest-environment jsdom
// INV-216 К4, К5, К6, К9: AiBox, the box in which the AI says what it found or asks („AI: Необичайна сума“ and a line
// under it; the HTML prototype `.aibox`, lines 455–460). Its parts, the heading for a screen reader, the two variants and
// the place of the buttons are checked here; the colours, the radius, the buttons in one row and on 375 px, the keyboard
// and the contrast (К4–К7) are measured in a browser, in e2e/ai-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/ai-box.tsx exports `AiBox`, a <div data-slot="ai-box"> that takes
// `title: string`, `level: 2 | 3 | 4 | 5 | 6` (the level of its heading, given by the screen), `variant?: 'default' |
// 'signal'`, `actions?: ReactNode` (the buttons, given by the screen) and its text as children; the spark is the <svg>.
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { AiBox } from './ai-box';
import { Button } from './button';

afterEach(cleanup);

const TITLE = 'AI: Необичайна сума';
const TEXT = 'Сумата е 3 пъти над обичайната за този доставчик.';

const boxOf = (el: HTMLElement) => el.closest('[data-slot="ai-box"]') as HTMLElement;

describe('К4: AiBox shows the spark, a bold heading and the text under it', () => {
  test('К4: „AI: Необичайна сума“ is a heading of the level the screen gives, with the text under it', () => {
    render(
      <AiBox title={TITLE} level={3}>
        {TEXT}
      </AiBox>,
    );
    const heading = screen.getByRole('heading', { level: 3, name: TITLE });
    const box = boxOf(heading);
    expect(box, 'the heading is not inside AiBox').toBeTruthy();
    const text = within(box).getByText(TEXT);
    // Under the heading: after it in the box, in its own element.
    expect(heading.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(heading.contains(text)).toBe(false);
    expect(heading.className).toContain('font-bold');
  });

  test('К4: the level of the heading comes from outside, 2 to 6', () => {
    for (const level of [2, 3, 4, 5, 6] as const) {
      render(<AiBox title={`${TITLE} ${level}`} level={level} />);
      expect(screen.getByRole('heading', { level, name: `${TITLE} ${level}` }).tagName).toBe(`H${level}`);
      cleanup();
    }
  });

  test('К4: the spark is decoration (aria-hidden) and comes before the heading', () => {
    render(
      <AiBox title={TITLE} level={2}>
        {TEXT}
      </AiBox>,
    );
    const heading = screen.getByRole('heading', { name: TITLE });
    const spark = boxOf(heading).querySelector('svg') as SVGElement;
    expect(spark, 'AiBox has no spark').toBeTruthy();
    expect(spark.closest('[aria-hidden="true"]'), 'the spark is read by a screen reader').toBeTruthy();
    expect(spark.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(heading.textContent).toBe(TITLE); // the name of the heading is only the title
  });

  test('К4: the ordinary box is the grey one with rounded corners (bg-muted, rounded-lg)', () => {
    render(<AiBox title={TITLE} level={2} />);
    const box = boxOf(screen.getByRole('heading', { name: TITLE }));
    expect(box.className).toContain('bg-muted');
    expect(box.className).toContain('rounded-lg');
    expect(box.className).not.toContain('bg-warning-soft');
  });
});

describe('К5: the variant „сигнал“ is yellow and its heading is in the colour of a warning, in words', () => {
  test('К5: the signal box is bg-warning-soft and its heading text-warning', () => {
    render(
      <AiBox title="AI: Възможен дубликат" level={2} variant="signal">
        {TEXT}
      </AiBox>,
    );
    const heading = screen.getByRole('heading', { name: 'AI: Възможен дубликат' });
    const box = boxOf(heading);
    expect(box.className).toContain('bg-warning-soft');
    expect(box.className).not.toContain('bg-muted');
    expect(heading.className).toContain('text-warning');
  });

  test('К5: the meaning is not only in the colour: the heading of the signal starts with words', () => {
    render(<AiBox title="AI: Възможен дубликат" level={2} variant="signal" />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.textContent).toMatch(/^\p{L}/u);
  });

  test('К5: the heading of the ordinary box is not in the colour of a warning', () => {
    render(<AiBox title={TITLE} level={2} />);
    expect(screen.getByRole('heading', { name: TITLE }).className).not.toContain('text-warning');
  });
});

describe('К6: the buttons the screen gives are under the text, in their order', () => {
  test('К6: „Наред е“ and „Защо е наред?“ come after the text, in the order they are given', () => {
    render(
      <AiBox
        title={TITLE}
        level={2}
        variant="signal"
        actions={
          <>
            <Button>Наред е</Button>
            <Button variant="outline">Защо е наред?</Button>
          </>
        }
      >
        {TEXT}
      </AiBox>,
    );
    const box = boxOf(screen.getByRole('heading', { name: TITLE }));
    const buttons = within(box).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Наред е', 'Защо е наред?']);
    const text = within(box).getByText(TEXT);
    for (const button of buttons) expect(text.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    // In one row: the two buttons are in one element together.
    expect(buttons[0]?.parentElement).toBe(buttons[1]?.parentElement);
  });

  test('К6: without buttons the box shows only the heading and the text', () => {
    render(
      <AiBox title={TITLE} level={2}>
        {TEXT}
      </AiBox>,
    );
    const box = boxOf(screen.getByRole('heading', { name: TITLE }));
    expect(within(box).queryAllByRole('button')).toEqual([]);
    expect(box.textContent).toBe(`${TITLE}${TEXT}`);
    // No empty row is left for the buttons.
    const empty = [...box.querySelectorAll('div, p')].filter((el) => el.textContent === '' && el.querySelector('svg') === null);
    expect(empty).toEqual([]);
  });

  test('К6: without text the box shows only the heading', () => {
    render(<AiBox title={TITLE} level={2} />);
    const box = boxOf(screen.getByRole('heading', { name: TITLE }));
    expect(box.textContent).toBe(TITLE);
    expect(box.querySelector('p')).toBeNull();
  });
});

describe('К9: the spark is the brand colour, the text never is', () => {
  test('К9: in both variants the spark is text-brand and neither the heading nor the text is', () => {
    for (const variant of ['default', 'signal'] as const) {
      render(
        <AiBox title={TITLE} level={2} variant={variant}>
          {TEXT}
        </AiBox>,
      );
      const heading = screen.getByRole('heading', { name: TITLE });
      const box = boxOf(heading);
      expect(box.querySelector('svg')?.getAttribute('class')).toContain('text-brand');
      expect(heading.className).not.toContain('text-brand');
      expect(within(box).getByText(TEXT).className).not.toContain('text-brand');
      expect(box.className).not.toContain('text-brand');
      cleanup();
    }
  });
});
