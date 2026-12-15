import { useMemo, useReducer } from 'react';

// The text of a value with the keys of every object in order, so two equal values give the same text.
function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  ) ?? 'undefined';
}

export interface Intent {
  // The Idempotency-Key of the intent.
  readonly key: string;
  // Called after a success: the next action is a new intent with a new key.
  readonly complete: () => void;
}

// One Idempotency-Key for one intent of the user, so a repeated request is not done twice. `data` is what the action sends (the values of the
// form). A double click, a retry after a network error or a new press after a timeout send the same key; the key is
// new after complete() (a success) or when `data` changes by value. The render writes nothing: the key is a memo of
// the values and of the count of completed intents, so a render React throws away leaves the committed key as it was.
export function useIntent(data?: unknown): Intent {
  const [completed, complete] = useReducer((n: number) => n + 1, 0);
  const text = stableText(data);
  const key = useMemo(() => crypto.randomUUID(), [text, completed]);
  return { key, complete };
}
