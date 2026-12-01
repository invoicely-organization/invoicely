import { type FormEvent, type ReactElement, useRef, useState } from 'react';
import { z } from 'zod';
import { ApiError } from '../api';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { FormField } from './form-field';
import { formTexts } from './texts';

export interface ReasonDialogProps {
  /** The button that opens the dialog; the focus goes back to it when the dialog closes. */
  readonly trigger: ReactElement;
  /** The question, "Защо е наред?". */
  readonly title: string;
  /** What the action is about, under the question (the text of the finding). */
  readonly description?: string | undefined;
  readonly actionLabel: string;
  /** The longest reason the api takes. */
  readonly maxLength: number;
  /**
   * Runs with the trimmed reason, never with an empty one. While its promise is pending another click does nothing.
   * The dialog closes on success; when it throws, the message of the error stays in the dialog (under the field when
   * the api names the field `reason`).
   */
  readonly onConfirm: (reason: string) => Promise<unknown>;
}

// An action that asks why (ADR-010 "Отхвърлянето иска причина"; ADR-001 §12 "Отключи"): the question, the field
// "Причина", the action and "Откажи". An empty reason is "Въведи причина" under the field and nothing is sent. The
// dialog of shared/ui keeps the focus inside and closes on Esc (ADR-001 §16).
export function ReasonDialog({ trigger, title, description, actionLabel, maxLength, onConfirm }: ReasonDialogProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  function onOpenChange(next: boolean): void {
    setOpen(next);
    if (next) return;
    setReason('');
    setFieldError(undefined);
    setFormError(null);
  }

  async function confirm(): Promise<void> {
    const parsed = z
      .string()
      .trim()
      .min(1, { error: formTexts.reasonRequired })
      .max(maxLength, { error: formTexts.reasonMax(maxLength) })
      .safeParse(reason);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? formTexts.reasonRequired);
      return;
    }
    if (running.current) return;
    running.current = true;
    setPending(true);
    setFieldError(undefined);
    setFormError(null);
    try {
      await onConfirm(parsed.data);
      onOpenChange(false);
    } catch (error) {
      const onField = error instanceof ApiError ? error.fields.find((f) => f.path === 'reason') : undefined;
      if (onField !== undefined) setFieldError(onField.message);
      else setFormError(error instanceof Error ? error.message : formTexts.actionFailed);
    } finally {
      running.current = false;
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void confirm();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent {...(description === undefined ? { 'aria-describedby': undefined } : {})}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description !== undefined && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
          <FormField name="reason" label={formTexts.reason} error={fieldError}>
            <Input type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {formError !== null && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {formTexts.confirmCancel}
            </Button>
            <Button type="submit" aria-disabled={pending} aria-busy={pending}>
              {actionLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
