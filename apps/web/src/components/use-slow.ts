import { useEffect, useState } from 'react';

// ADR-001 §13: a skeleton comes only after 200 ms of waiting, so an answer that is quick does not flash.
export const SKELETON_AFTER_MS = 200;

/** True once `waiting` has lasted 200 ms without a break. */
export function useSlow(waiting: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SKELETON_AFTER_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  return waiting && slow;
}
