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
  readonly pending: boolean;
  readonly onCancel: () => void;
  /** The action on a click; without it the action is the submit button of the dialog's form. */
  readonly onAction?: (() => void) | undefined;
  /** The text of the button that closes the dialog without the action; "Откажи" unless the task names another one. */
  readonly cancelLabel?: string | undefined;
}

// The foot of a dialog with an action: "Откажи" and the action, in the order of the prototype's Dialog.
export function DialogActions({ actionLabel, pending, onCancel, onAction, cancelLabel }: DialogActionsProps) {
  return (
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel}>
        {cancelLabel ?? formTexts.confirmCancel}
      </Button>
      <Button
        type={onAction === undefined ? 'submit' : 'button'}
        aria-disabled={pending}
        aria-busy={pending}
        {...(onAction === undefined ? {} : { onClick: onAction })}
      >
        {actionLabel}
      </Button>
    </DialogFooter>
  );
}
