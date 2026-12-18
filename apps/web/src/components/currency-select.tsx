import { CURRENCIES, type Currency } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface CurrencySelectProps {
  /** A currency of the list, or one kept outside it (a scan read „BGN“): it is shown as it is kept, first in the list. */
  /** Null: none is chosen yet, and none is assumed: the field is empty with `placeholder`. */
  readonly value: string | null;
  readonly placeholder?: string | undefined;
  readonly onChange: (value: Currency) => void;
  readonly onBlur?: () => void;
  readonly disabled?: boolean | undefined;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function isCurrency(value: string): value is Currency {
  return (CURRENCIES as readonly string[]).includes(value);
}

// The currency of an amount or an account: the euro first, then the currencies of the contract (CURRENCIES of
// packages/shared: the euro and those with a rate of the ECB; no lev). A currency kept outside them is shown as it is,
// never as another one: a person sees what is kept and chooses one of the list. A child of FormField („Валута“).
export function CurrencySelect({ value, placeholder, onChange, onBlur, disabled, ...field }: CurrencySelectProps) {
  return (
    <Select value={value ?? ''} onValueChange={(next) => (isCurrency(next) ? onChange(next) : undefined)} disabled={disabled}>
      <SelectTrigger {...field} onBlur={onBlur}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {(value === null || isCurrency(value) ? CURRENCIES : [value, ...CURRENCIES]).map((code) => (
          <SelectItem key={code} value={code}>
            {code}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
