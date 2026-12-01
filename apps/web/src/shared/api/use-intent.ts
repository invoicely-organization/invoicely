import { useCallback, useReducer, useRef } from 'react';

// The text of a value with the keys of every object in order, so two equal values give the same text.
function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  ) ?? 'undefined';
}

export interface Intent {
  // The Idempotency-Key of the intent (ADR-001 §11).
  readonly key: string;
  // Called after a success: the next action is a new intent with a new key.
  readonly complete: () => void;
}

// One Idempotency-Key for one intent of the user (ADR-001 §11). `data` is what the action sends (the values of the
// form). A double click, a retry after a network error or a new press after a timeout send the same key; the key is
// new after complete() (a success) or when `data` changes by value.
export function useIntent(data?: unknown): Intent {
  const current = useRef<{ key: string; text: string } | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const text = stableText(data);
  if (current.current === null || current.current.text !== text) {
    current.current = { key: crypto.randomUUID(), text };
  }
  const complete = useCallback(() => {
    current.current = null;
    rerender();
  }, []);
  return { key: current.current.key, complete };
}
