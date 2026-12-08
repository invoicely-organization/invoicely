import { type FormEvent, type ReactElement, useState } from 'react';
import { z } from 'zod';
import { ApiError } from '../helpers/api-error';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './modal';
import { Input } from './input';
import { DialogActions } from './dialog-actions';
import { useRunOnce } from './use-run-once';
import { FormField } from './form-field';
import { t } from '../i18n/t';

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
  /** The reason as typed; the caller keeps it, so its Idempotency-Key can follow it (useIntent). Emptied on close. */
  readonly reason: string;
  readonly onReasonChange: (reason: string) => void;
  /**
   * Runs with the trimmed reason, never with an empty one. While its promise is pending another click does nothing.
   * The dialog closes on success; when it throws, the message of the error stays in the dialog (under the field when
   * the api names the field `reason`).
   */
  readonly onConfirm: (reason: string) => Promise<unknown>;
}

// An action that asks why (ADR-010 "Отхвърлянето иска причина"; ADR-001 §12 "Отключи"): the question, the field
// "Причина", the action and "Откажи". An empty reason is "Въведи причина" under the field and nothing is sent. The
// dialog of components keeps the focus inside and closes on Esc (ADR-001 §16).
export function ReasonDialog(props: ReasonDialogProps) {
  const { trigger, title, description, actionLabel, maxLength, reason, onReasonChange, onConfirm } = props;
  const [open, setOpen] = useState(false);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const once = useRunOnce();

  function onOpenChange(next: boolean): void {
    setOpen(next);
    if (next) return;
    onReasonChange('');
    setFieldError(undefined);
    setFormError(null);
  }

  async function confirm(): Promise<void> {
    const parsed = z
      .string()
      .trim()
      .min(1, { error: t('form.reasonRequired') })
      .max(maxLength, { error: t('form.reasonMax', { max: maxLength }) })
      .safeParse(reason);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? t('form.reasonRequired'));
      return;
    }
    await once.run(async () => {
      setFieldError(undefined);
      setFormError(null);
      try {
        await onConfirm(parsed.data);
        onOpenChange(false);
      } catch (error) {
        const onField = error instanceof ApiError ? error.fields.find((f) => f.path === 'reason') : undefined;
        if (onField !== undefined) setFieldError(onField.message);
        else setFormError(error instanceof Error ? error.message : t('form.actionFailed'));
      }
    });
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
          <FormField name="reason" label={t('form.reason')} error={fieldError}>
            <Input type="text" value={reason} onChange={(e) => onReasonChange(e.target.value)} />
          </FormField>
          {formError !== null && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogActions actionLabel={actionLabel} pending={once.pending} onCancel={() => onOpenChange(false)} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
