import { useId } from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { cn } from '../../components/utils';
import { t } from '../../i18n/t';
import { numberStateOf, type InvoiceNumbering, type NumberState } from './invoice-number';
import { headPath, type InvoiceForm } from './use-invoice-form';

interface InvoiceNumberFieldProps {
  readonly form: InvoiceForm;
  readonly numbering: InvoiceNumbering;
}

/** „Липсват номера 0000000033 до 0000000039.“, or „Липсва номер 0000000033.“ for one. */
function skippedText(from: string, to: string): string {
  return from === to ? t('invoices.number.skippedOne', { n: from }) : t('invoices.number.skipped', { from, to });
}

function hintOf(state: NumberState): string | undefined {
  if (state.kind === 'first') return t('invoices.number.first');
  if (state.kind === 'ok') return t('invoices.number.willBe', { n: state.number, next: state.following[0], after: state.following[1] });
  return undefined;
}

// „Фактура №“ of „Нова фактура“ (INV-226 К12–К16; the approved sketches 1, 3б, 3д): the number is written in the invoice
// itself. Before the first invoice it is empty with the suggestion of the server; after it, the next number. Under it,
// what the invoice will be; a jump forward is allowed with a yellow warning and „Върни …“. A number that is issued or
// before the last one is said under it at „Издай“ (the rule of the contract, the same the api refuses with).
export function InvoiceNumberField({ form, numbering }: InvoiceNumberFieldProps) {
  const warningId = useId();
  const path = headPath('requestedNumber');
  const typed = form.values.requestedNumber;
  const error = form.errors[path];
  const state = numberStateOf(numbering, typed);
  const skip = state.kind === 'skip' && error === undefined ? state : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="md:max-w-xs">
        <FormField name={path} label={t('invoices.field.number')} hint={error === undefined ? hintOf(state) : undefined} error={error}>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            placeholder={state.kind === 'first' ? t('invoices.number.placeholder', { n: state.suggested }) : undefined}
            aria-describedby={skip === null ? undefined : warningId}
            className={cn('font-mono tabular-nums', skip !== null && 'border-warning focus-visible:border-warning')}
            onChange={(event) => form.set('requestedNumber', event.target.value)}
          />
        </FormField>
      </div>
      {skip !== null && (
        <Alert id={warningId} variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-col items-start gap-1">
            <p className="font-semibold">{skippedText(skip.from, skip.to)}</p>
            <p>{t('invoices.number.inOrder')}</p>
            <Button type="button" variant="link" size="inline" onClick={() => form.set('requestedNumber', skip.next)}>
              {t('invoices.number.back', { n: skip.next })}
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
