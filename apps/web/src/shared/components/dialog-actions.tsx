import { useRef, useState } from 'react';
import { Button } from '../ui/button';
import { DialogFooter } from '../ui/dialog';
import { formTexts } from './texts';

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

interface DialogActionsProps {
  readonly actionLabel: string;
  /** The text of the button that closes the dialog; „Откажи“ unless the screen names it (INV-92 К19, К20: „Отказ“). */
  readonly cancelLabel?: string | undefined;
  readonly pending: boolean;
  /** The action is not possible yet, e.g. while a field is wrong (INV-92 К2: „Запиши“ не е активен). */
  readonly disabled?: boolean | undefined;
  readonly onCancel: () => void;
  /** The action on a click; without it the action is the submit button of the dialog's form. */
  readonly onAction?: (() => void) | undefined;
}

// The foot of a dialog with an action: "Откажи" and the action, in the order of the prototype's Dialog.
export function DialogActions({ actionLabel, cancelLabel, pending, disabled, onCancel, onAction }: DialogActionsProps) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel}>
        {cancelLabel ?? formTexts.confirmCancel}
      </Button>
      <Button
        type={onAction === undefined ? 'submit' : 'button'}
        disabled={disabled}
        aria-disabled={pending}
        aria-busy={pending}
        {...(onAction === undefined ? {} : { onClick: onAction })}
      >
        {actionLabel}
      </Button>
    </DialogFooter>
  );
}
