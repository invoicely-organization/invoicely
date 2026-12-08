// @vitest-environment jsdom
// INV-106 К10: useIntent() keeps one Idempotency-Key for one intent of the user (ADR-001 §11).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/services/index.ts exports `useIntent(data?: unknown): { key: string; complete: () => void }`.
//   `data` is what the action sends (the form values); `key` is a crypto.randomUUID(); `complete()` is called after
//   a success. The key stays the same while `data` is equal by value and complete() was not called; it is new after
//   complete() or when `data` changes by value.
// - The test renders the hook with @testing-library/react in jsdom (ADR-001 §18: Vitest and Testing Library), so
//   `@testing-library/react` and `jsdom` are devDependencies of apps/web.
import { act, renderHook } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { useIntent } from './use-intent';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A made-up invoice to issue (ADR-001 §11: "Издай").
const invoice = {
  number: '0000000151',
  counterpartyEik: '204567893',
  counterpartyVat: 'BG204567893',
  lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 100000, vatRateBp: 2000 }],
};

describe('К10: useIntent()', () => {
  test('К10: a double click and a retry after a network error send the same key', () => {
    const { result, rerender } = renderHook(({ data }) => useIntent(data), { initialProps: { data: invoice } });
    const first = result.current.key;
    expect(first).toMatch(UUID); // ADR-001 §11: crypto.randomUUID()

    // Double click: the same intent asks for the key twice.
    expect(result.current.key).toBe(first);
    // The request failed in the network; the form renders again with the same values (a new object, equal by value).
    rerender({ data: structuredClone(invoice) });
    expect(result.current.key).toBe(first); // К10: "ключът е същият"
  });

  test('К10: after a success the key is new', () => {
    const { result, rerender } = renderHook(({ data }) => useIntent(data), { initialProps: { data: invoice } });
    const first = result.current.key;

    act(() => result.current.complete());
    rerender({ data: invoice });

    expect(result.current.key).toMatch(UUID);
    expect(result.current.key).not.toBe(first); // К10: "след успех ... ключът е нов"
  });

  test('К10: after a change of the data the key is new', () => {
    const { result, rerender } = renderHook(({ data }) => useIntent(data), { initialProps: { data: invoice } });
    const first = result.current.key;

    rerender({
      data: {
        ...invoice,
        lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 110000, vatRateBp: 2000 }],
      },
    });

    expect(result.current.key).toMatch(UUID);
    expect(result.current.key).not.toBe(first); // К10: "след промяна на данните ключът е нов"
  });

  test('К10: two different intents have different keys', () => {
    const issue = renderHook(() => useIntent(invoice));
    const other = renderHook(() => useIntent({ period: '2026-10' }));
    expect(issue.result.current.key).not.toBe(other.result.current.key);
  });
});
