// @vitest-environment jsdom
// INV-216 К1, К2, К9: AiLine, the muted line with the orange spark in front that says what the AI did or decided
// („AI: фирмата е получател, значи е разход“; the HTML prototype `.ai-line`, lines 372–373 and `aiLine` at 1197).
// What a screen reader gets and how the line is built are checked here; the look, the wrapping at 375 px and two lines
// one under the other (К2, К3) are measured in a browser, in e2e/ai-components-browser.test.mjs.
//
// Contract this test assumes: apps/web/src/components/ai-line.tsx exports `AiLine`, a <p data-slot="ai-line"> that takes
// the props of a <p> and its text as children; the spark is the <svg> inside it.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { AiLine } from './ai-line';

afterEach(cleanup);

const TEXT = 'AI: фирмата е получател, значи е разход';

// The element and every ancestor up to `stop`: is any of them hidden from a screen reader?
function hiddenFromReader(el: Element, stop: Element): boolean {
  for (let node: Element | null = el; node && node !== stop.parentElement; node = node.parentElement) {
    if (node.getAttribute('aria-hidden') === 'true') return true;
  }
  return false;
}

describe('К1: AiLine is one line of text with the spark in front', () => {
  test('К1: „AI: фирмата е получател, значи е разход“ is one paragraph whose text is only the sentence', () => {
    render(<AiLine>{TEXT}</AiLine>);
    const line = screen.getByText(TEXT).closest('[data-slot="ai-line"]');
    expect(line, 'the text is not inside AiLine').toBeTruthy();
    expect(line?.tagName).toBe('P');
    expect(line?.textContent).toBe(TEXT); // the spark adds no text for a screen reader
  });

  test('К1: the spark is in front of the text and is decoration (aria-hidden)', () => {
    render(<AiLine>{TEXT}</AiLine>);
    const line = screen.getByText(TEXT).closest('[data-slot="ai-line"]') as HTMLElement;
    const spark = line.querySelector('svg');
    expect(spark, 'AiLine has no spark').toBeTruthy();
    expect(hiddenFromReader(spark as SVGElement, line), 'the spark is read by a screen reader').toBe(true);
    // In front: the spark comes before the text in the line.
    const text = screen.getByText(TEXT);
    expect((spark as SVGElement).compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  test('К1: the text is muted and small (text-muted-foreground, text-sm)', () => {
    render(<AiLine>{TEXT}</AiLine>);
    const line = screen.getByText(TEXT).closest('[data-slot="ai-line"]') as HTMLElement;
    expect(line.className).toContain('text-muted-foreground');
    expect(line.className).toContain('text-sm');
  });

  test('К1: a screen gives AiLine the props of a paragraph (id, className)', () => {
    render(
      <AiLine id="ai-direction" className="mt-2">
        {TEXT}
      </AiLine>,
    );
    const line = document.getElementById('ai-direction');
    expect(line?.getAttribute('data-slot')).toBe('ai-line');
    expect(line?.className).toContain('mt-2');
  });
});

describe('К2: a long text wraps under the start of the text, the spark stays at the top on the left', () => {
  test('К2: the text is its own box next to the spark, so its second line starts where the first does', () => {
    render(<AiLine>{TEXT}</AiLine>);
    const text = screen.getByText(TEXT);
    const line = text.closest('[data-slot="ai-line"]') as HTMLElement;
    expect(text, 'the text is not in its own element').not.toBe(line);
    expect(text.querySelector('svg')).toBeNull();
    expect(line.className).toContain('items-start'); // the spark at the top, not in the middle of two lines
  });
});

describe('К9: the spark is the brand colour, the text never is', () => {
  test('К9: the spark is text-brand and the line itself is not', () => {
    render(<AiLine>{TEXT}</AiLine>);
    const line = screen.getByText(TEXT).closest('[data-slot="ai-line"]') as HTMLElement;
    expect(line.querySelector('svg')?.getAttribute('class')).toContain('text-brand');
    expect(line.className).not.toContain('text-brand');
    expect(screen.getByText(TEXT).className).not.toContain('text-brand');
  });
});
