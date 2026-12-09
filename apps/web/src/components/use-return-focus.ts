import { useLayoutEffect, useRef } from 'react';

// A dialog opened without a Radix trigger (its `open` comes from the screen) gives the focus back itself when it
// closes (ADR-001 §16). The hook remembers the element that had the focus when the dialog opened (the button that
// opened it): the layout effect runs before the dialog moves the focus inside. Its answer is the `onCloseAutoFocus` of
// the dialog's content; an opener that is no longer on the page leaves the focus to the dialog.
export function useReturnFocus(open: boolean): (event: Event) => void {
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  return (event) => {
    const el = opener.current;
    if (el === null || !el.isConnected) return;
    event.preventDefault();
    el.focus();
  };
}
