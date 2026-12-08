// @vitest-environment jsdom
// INV-188 К4: useIntent() keeps one Idempotency-Key for one intent even when React starts a render and then throws it
// away (ADR-001 §11: one key for one intent; React's rule of a pure render). The review warning on use-intent.ts:26 of
// PR #21: "Ако React започне render и после го изостави, ключът може да се смени, без формата видимо да е променена.
// Тогава повторът праща нов Idempotency-Key и сървърът може да издаде втори номер."
//
// Contract this test assumes (as in INV-106 К10; say so in the PR if it differs, and the test author decides):
// - apps/web/src/services/index.ts exports `useIntent(data?: unknown): { key: string; complete: () => void }`.
//
// How the render is thrown away: a transition renders the form with new values and suspends, so React keeps the
// committed form with the old values on the screen and drops the render. The next render of the old values must show
// the same key as before.
import { act, render } from '@testing-library/react';
import { startTransition, Suspense, useState } from 'react';
import { describe, expect, test } from 'vitest';
import { useIntent } from './use-intent';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A made-up invoice to issue (ADR-001 §11: "Издай"), and the same invoice with the amount the user started to type.
const invoice = {
  number: '0000000417',
  counterpartyEik: '131234568',
  counterpartyVat: 'BG131234568',
  lines: [{ description: 'Абонаментно счетоводно обслужване, ноември 2026', netCents: 12550, vatRateBp: 2000 }],
};
const changedInvoice = {
  ...invoice,
  lines: [{ description: 'Абонаментно счетоводно обслужване, ноември 2026', netCents: 7450, vatRateBp: 2000 }],
};

interface FormState {
  data: unknown;
  suspend: boolean;
  tick: number;
}

// A promise that never settles: the render that reads it stays suspended and is never committed.
const never = new Promise<never>(() => undefined);

function IssueForm({ data, suspend }: { data: unknown; suspend: boolean }) {
  const { key } = useIntent(data);
  if (suspend) throw never;
  return <output data-testid="key">{key}</output>;
}

function harness() {
  let setState: (update: (s: FormState) => FormState) => void = () => undefined;
  function Host() {
    const [state, set] = useState<FormState>({ data: invoice, suspend: false, tick: 0 });
    setState = set;
    return (
      <Suspense fallback={<output data-testid="key">loading</output>}>
        <IssueForm key="form" data={state.data} suspend={state.suspend} />
        <span hidden>{state.tick}</span>
      </Suspense>
    );
  }
  return { Host, update: (u: (s: FormState) => FormState) => setState(u) };
}

describe('К4: useIntent() and a render that React throws away', () => {
  test('К4: a dropped render with other values does not change the key of the values on the screen', async () => {
    const { Host, update } = harness();
    const view = render(<Host />);
    const keyOnScreen = () => view.getByTestId('key').textContent;
    const first = keyOnScreen();
    expect(first).toMatch(UUID); // ADR-001 §11: crypto.randomUUID()

    // React starts a render of the form with other values and throws it away (the transition suspends).
    await act(async () => {
      startTransition(() => update((s) => ({ ...s, data: changedInvoice, suspend: true })));
      await Promise.resolve();
    });
    expect(keyOnScreen()).toBe(first); // the committed form is unchanged

    // The form renders again with the values on the screen (e.g. the retry after a network error).
    await act(async () => {
      update((s) => ({ ...s, data: structuredClone(invoice), suspend: false, tick: s.tick + 1 }));
      await Promise.resolve();
    });

    // К4: "ключът може да се смени, без формата видимо да е променена": it must not.
    expect(keyOnScreen()).toBe(first);
  });
});
