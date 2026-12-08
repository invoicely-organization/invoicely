import { Button } from '../../components/button';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import type { CounterpartyForm } from './use-counterparty-form';

/** A save the api refused: each error under its field; one without a field, or no answer at all, over „Запиши“. */
export function showSaveError(form: CounterpartyForm, error: unknown): void {
  if (error instanceof ApiError && error.fields.length > 0) form.showErrors(error.fields);
  else form.showFormError(error instanceof ApiError ? error.message : t('counterparties.saveFailed'));
}

interface CounterpartyFormFooterProps {
  readonly form: CounterpartyForm;
  readonly pending: boolean;
  /** „Запиши“ is not active, e.g. before „Нов контрагент“ has an ЕИК. */
  readonly disabled?: boolean;
}

// The end of a form of a counterparty (INV-223 К15): under a line, the error that belongs to no field and „Запиши“,
// the one main action of the page, on the right as in the sketches.
export function CounterpartyFormFooter({ form, pending, disabled = false }: CounterpartyFormFooterProps) {
  return (
    <>
      {form.formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {form.formError}
        </p>
      )}
      <div className="flex justify-end border-t pt-5">
        <Button type="submit" disabled={disabled || pending} aria-busy={pending}>
          {t('counterparties.save')}
        </Button>
      </div>
    </>
  );
}
