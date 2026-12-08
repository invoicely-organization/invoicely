import { useRef, useState } from 'react';

// One run of a dialog's action at a time: while the promise of a run is pending, another call does nothing, so a double
// click runs the action once (ADR-001 §11). `pending` marks the action button.
export function useRunOnce(): { readonly pending: boolean; readonly run: (work: () => Promise<void>) => Promise<void> } {
  const running = useRef(false);
  const [pending, setPending] = useState(false);

  async function run(work: () => Promise<void>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setPending(true);
    try {
      await work();
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  return { pending, run };
}
