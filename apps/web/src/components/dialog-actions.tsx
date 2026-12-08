import { Button } from './button';
import { DialogFooter } from './modal';
import { t } from '../i18n/t';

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
        {cancelLabel ?? t('form.confirmCancel')}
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
