import { useLayoutEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './modal';
import { DialogActions } from './dialog-actions';
import { useRunOnce } from './use-run-once';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string | undefined;
  readonly actionLabel: string;
  /** The text of the button that closes the dialog without the action; „Откажи“ unless the screen names it (INV-92 К20: „Отказ“). */
  readonly cancelLabel?: string | undefined;
  /** Runs once per opening: while its promise is pending, another click does nothing. The dialog closes on success. */
  readonly onConfirm: () => void | Promise<unknown>;
}

// A question, the action and "Откажи" (or the screen's own cancelLabel). The dialog of components keeps the focus inside,
// closes on Esc and gives the focus back to the button that opened it (ADR-001 §16).
export function ConfirmDialog({ open, onOpenChange, title, description, actionLabel, cancelLabel, onConfirm }: ConfirmDialogProps) {
  const once = useRunOnce();
  const opener = useRef<HTMLElement | null>(null);

  // The element that had the focus when the dialog opened (the button that opened it). The layout effect runs before
  // the dialog moves the focus inside; the dialog has no Radix trigger, so it gives the focus back here itself.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  const confirm = () =>
    once.run(async () => {
      try {
        await onConfirm();
        onOpenChange(false);
      } catch {
        // The action failed: the dialog stays open and the caller shows its error (ADR-001 §11).
      }
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
        onCloseAutoFocus={(event) => {
          const el = opener.current;
          if (el === null || !el.isConnected) return;
          event.preventDefault();
          el.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogActions
          actionLabel={actionLabel}
          cancelLabel={cancelLabel}
          pending={once.pending}
          onCancel={() => onOpenChange(false)}
          onAction={() => void confirm()}
        />
      </DialogContent>
    </Dialog>
  );
}
