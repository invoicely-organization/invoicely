import { CURRENCIES, type Currency } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface CurrencySelectProps<C extends string = Currency> {
  /**
   * A currency of the list, or one kept outside it: it is shown as it is kept, first in the list. Null: none is chosen
   * yet, and none is assumed: the field is empty with `placeholder`.
   */
  readonly value: string | null;
  /** The currencies to choose from; CURRENCIES when not given. */
  readonly currencies?: readonly C[];
  readonly placeholder?: string | undefined;
  readonly onChange: (value: C) => void;
  readonly onBlur?: () => void;
  readonly disabled?: boolean | undefined;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// The currency of an amount or an account: the euro first, then the currencies of the contract (CURRENCIES of
// packages/shared: the euro and those with a rate of the ECB; no lev), or the list given (an expense has the lev too). A
// currency kept outside the list is shown as it is, never as another one: a person sees what is kept and chooses one of
// the list. A child of FormField („Валута“).
export function CurrencySelect<C extends string = Currency>({ value, currencies, placeholder, onChange, onBlur, disabled, ...field }: CurrencySelectProps<C>) {
  const list: readonly string[] = currencies ?? CURRENCIES;
  const find = (code: string): C | undefined => (currencies ?? (CURRENCIES as readonly string[] as readonly C[])).find((one) => one === code);
  return (
    <Select
      value={value ?? ''}
      onValueChange={(next) => {
        const chosen = find(next);
        if (chosen !== undefined) onChange(chosen);
      }}
      disabled={disabled}
    >
      <SelectTrigger {...field} onBlur={onBlur}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {(value === null || list.includes(value) ? list : [value, ...list]).map((code) => (
          <SelectItem key={code} value={code}>
            {code}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
