import { useCallback } from 'react';
import { Input } from './input';
import { cn } from './utils';
import { formatDecimalText, parseDecimalValue } from './decimal-text';
import { FieldMessage } from './field-message';
import { useTextField, type ControlledFieldProps, type ParsedText } from './use-text-field';
import { t } from '../i18n/t';

export interface DecimalInputProps extends ControlledFieldProps<string> {
  /** False by default. */
  readonly allowNegative?: boolean | undefined;
  /** Told on every change whether the text is a number or empty (true) or not (false): both give the form null. */
  readonly onTextValidity?: ((valid: boolean) => void) | undefined;
  /** What the empty field shows, as „0,00“ in the price of a line (the approved sketches of INV-227). */
  readonly placeholder?: string | undefined;
}

// A quantity or a unit price (ADR-003 §1: numeric(18,4)): up to 4 decimals; the value is text with a decimal point,
// "2,5" gives "2.5". The browser does not multiply it by anything: the totals come from the preview (ADR-001 §5).
export function DecimalInput({ value, onChange, onBlur, allowNegative = false, onTextValidity, className, ref, ...rest }: DecimalInputProps) {
  const parse = useCallback(
    (text: string): ParsedText<string> => {
      const r = parseDecimalValue(text, allowNegative);
      switch (r.kind) {
        case 'empty':
          return { ok: true, value: null };
        case 'value':
          return { ok: true, value: r.value };
        case 'too-many-decimals':
          return { ok: false, message: t('form.decimalTooManyDecimals') };
        case 'negative':
          return { ok: false, message: t('form.decimalNegative') };
        case 'too-large':
          return { ok: false, message: t('form.decimalTooLarge') };
        case 'invalid':
          return { ok: false, message: t('form.decimalInvalid') };
      }
    },
    [allowNegative],
  );
  const field = useTextField({
    value,
    onChange,
    onBlur,
    parse,
    format: formatDecimalText,
    describedBy: rest['aria-describedby'],
    ariaInvalid: rest['aria-invalid'],
    onTextValidity,
  });
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        {...rest}
        {...field.inputProps}
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={cn('text-right tabular-nums', className)}
      />
      {field.message !== null && <FieldMessage id={field.messageId}>{field.message}</FieldMessage>}
    </div>
  );
}
