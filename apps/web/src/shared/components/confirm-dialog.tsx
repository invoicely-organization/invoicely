import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { formTexts } from './texts';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string | undefined;
  readonly actionLabel: string;
  /** Runs once per opening: while its promise is pending, another click does nothing. The dialog closes on success. */
  readonly onConfirm: () => void | Promise<unknown>;
  /** false: no X in the corner; the question is answered only with the action or "Откажи". */
  readonly showCloseButton?: boolean;
}

// A question, the action and "Откажи". The dialog of shared/ui keeps the focus inside, closes on Esc and gives the
// focus back to the button that opened it (ADR-001 §16).
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  actionLabel,
  onConfirm,
  showCloseButton = true,
}: ConfirmDialogProps) {
  const running = useRef(false);
  const [pending, setPending] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  // The element that had the focus when the dialog opened (the button that opened it). The layout effect runs before
  // the dialog moves the focus inside; the dialog has no Radix trigger, so it gives the focus back here itself.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  const confirm = async () => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // The action failed: the dialog stays open and the caller shows its error (ADR-001 §11).
    } finally {
      running.current = false;
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={showCloseButton}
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
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {formTexts.confirmCancel}
          </Button>
          <Button type="button" aria-disabled={pending} onClick={() => void confirm()}>
            {actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
