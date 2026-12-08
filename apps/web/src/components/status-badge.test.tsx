// @vitest-environment jsdom
// INV-109 "Какво правим", StatusBadge (ADR-001 §16 "Цветът никога не е единственият знак"): a status with its text and
// one of four tones: neutral, success, warning, error. The tones are the chips of components Badge; К12: axe finds
// nothing "serious" or "critical" (the contrast in a real browser is in e2e/storybook.test.mjs, over the stories).
//
// Contract this test assumes: components exports `StatusBadge` with `tone` and `label`, and the type
// `StatusTone`; the badge carries its tone in `data-tone`.
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, expect, test } from 'vitest';
import { StatusBadge } from './status-badge';
import type { StatusTone } from './status-badge';

afterEach(() => cleanup());

const TONES: readonly StatusTone[] = ['neutral', 'success', 'warning', 'error'];

test('"Какво правим": each of the four tones shows its text; the colour is never alone', () => {
  for (const tone of TONES) {
    cleanup();
    render(<StatusBadge tone={tone} label={`Статус ${tone}`} />);
    const badge = screen.getByText(`Статус ${tone}`);
    expect(badge.getAttribute('data-tone')).toBe(tone);
  }
});

test('"Какво правим": the four tones are four different looks (the chips of components Badge)', () => {
  const looks = TONES.map((tone) => {
    cleanup();
    render(<StatusBadge tone={tone} label="Статус" />);
    return screen.getByText('Статус').className;
  });
  expect(new Set(looks).size).toBe(4);
});

test('"Какво правим": a badge without a text does not compile', () => {
  // @ts-expect-error the text is required: the colour is never the only sign (ADR-001 §16)
  const ui = <StatusBadge tone="warning" />;
  expect(ui).toBeTruthy();
});

test('К12: axe finds nothing "serious" or "critical" in the four tones', async () => {
  render(
    <div>
      {TONES.map((tone) => (
        <StatusBadge key={tone} tone={tone} label={`Статус ${tone}`} />
      ))}
    </div>,
  );
  const result = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
});
