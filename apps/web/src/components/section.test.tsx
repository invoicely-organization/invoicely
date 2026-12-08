// @vitest-environment jsdom
// INV-220 К4 and the four states of components/section (ADR-001 §13): first loading, empty, error, data.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Section, type SectionState } from './section';

const TITLE = 'Банкови сметки';
const skeletons = () => document.querySelectorAll('[data-slot="skeleton"]').length;
const view = (state: SectionState) => (
  <Section title={TITLE} state={state}>
    <p>BG21 STSA 9300 0012 3456 78</p>
  </Section>
);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Section', () => {
  test('К4: data that comes in under 200 ms shows no skeleton at all', () => {
    const { rerender } = render(view({ kind: 'loading' }));
    expect(skeletons()).toBe(0);
    act(() => void vi.advanceTimersByTime(199));
    expect(skeletons()).toBe(0);
    rerender(view({ kind: 'data' }));
    expect(screen.getByText('BG21 STSA 9300 0012 3456 78')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1000));
    expect(skeletons()).toBe(0); // К4: "скелет не се показва"
  });

  test('К4: slower data shows the skeleton after 200 ms and only until the data comes', () => {
    const { rerender } = render(view({ kind: 'loading' }));
    act(() => void vi.advanceTimersByTime(200));
    expect(skeletons()).toBeGreaterThan(0);
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText('BG21 STSA 9300 0012 3456 78')).toBeNull();
    rerender(view({ kind: 'data' }));
    expect(skeletons()).toBe(0); // "само до идването им"
    expect(screen.getByText('BG21 STSA 9300 0012 3456 78')).toBeTruthy();
  });

  test('the section is a region named by its title, with the action on the right of it', () => {
    render(
      <Section title={TITLE} state={{ kind: 'data' }} action={<button type="button">Добави сметка</button>}>
        <p>данни</p>
      </Section>,
    );
    const region = screen.getByRole('region', { name: TITLE });
    expect(within(region).getByRole('heading', { name: TITLE, level: 2 })).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Добави сметка' })).toBeTruthy();
  });

  test('empty: the line of the empty state instead of the data, the action stays', () => {
    render(
      <Section title={TITLE} state={{ kind: 'empty', text: 'Още няма банкови сметки' }} action={<button type="button">Добави сметка</button>}>
        <p>данни</p>
      </Section>,
    );
    expect(screen.getByText('Още няма банкови сметки')).toBeTruthy();
    expect(screen.queryByText('данни')).toBeNull();
    expect(screen.getByRole('button', { name: 'Добави сметка' })).toBeTruthy();
  });

  test('error: the text, the number of the request and „Опитай пак“, which calls onRetry', () => {
    const onRetry = vi.fn();
    render(view({ kind: 'error', text: 'Банковите сметки не се заредиха.', requestId: 'req-220', onRetry }));
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Банковите сметки не се заредиха.')).toBeTruthy();
    expect(alert.textContent).toContain('req-220');
    within(alert).getByRole('button', { name: 'Опитай пак' }).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('BG21 STSA 9300 0012 3456 78')).toBeNull();
  });
});
