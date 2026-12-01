import { useCallback } from 'react';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';
import { FieldMessage } from './field-message';
import { formatMoneyAmount } from '../format';
import { parseMoneyText } from './money-text';
import { formTexts } from './texts';
import { useTextField, type ControlledFieldProps, type ParsedText } from './use-text-field';

export interface MoneyInputProps extends ControlledFieldProps<number> {
  /** False by default: "-5" is refused with "Сумата не може да е отрицателна". */
  readonly allowNegative?: boolean | undefined;
}

// ADR-001 §5: the only field for an amount. The value is integer euro cents (116050), the text "1 160,50".
export function MoneyInput({ value, onChange, onBlur, allowNegative = false, className, ref, ...rest }: MoneyInputProps) {
  const parse = useCallback(
    (text: string): ParsedText<number> => {
      const r = parseMoneyText(text, allowNegative);
      switch (r.kind) {
        case 'empty':
          return { ok: true, value: null };
        case 'cents':
          return { ok: true, value: r.cents };
        case 'negative':
          return { ok: false, message: formTexts.moneyNegative };
        case 'too-large':
          return { ok: false, message: formTexts.moneyTooLarge };
        case 'invalid':
          return { ok: false, message: formTexts.moneyInvalid };
      }
    },
    [allowNegative],
  );
  const field = useTextField({
    value,
    onChange,
    onBlur,
    parse,
    format: formatMoneyAmount,
    describedBy: rest['aria-describedby'],
    ariaInvalid: rest['aria-invalid'],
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
