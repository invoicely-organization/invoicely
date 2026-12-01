import { CURRENCIES, type Currency } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

export interface CurrencySelectProps {
  readonly value: Currency;
  readonly onChange: (value: Currency) => void;
  readonly onBlur?: () => void;
  readonly disabled?: boolean | undefined;
  /** Given by FormField: the label points to the trigger, the error is tied to it (ADR-001 §16). */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function isCurrency(value: string): value is Currency {
  return (CURRENCIES as readonly string[]).includes(value);
}

// The currency of an amount or an account: the euro first, then the currencies of the contract (CURRENCIES of
// packages/shared: the euro and those with a rate of the ECB; no lev). A child of FormField (INV-92 „Валута“).
export function CurrencySelect({ value, onChange, onBlur, disabled, ...field }: CurrencySelectProps) {
  return (
    <Select value={value} onValueChange={(next) => (isCurrency(next) ? onChange(next) : undefined)} disabled={disabled}>
      <SelectTrigger {...field} onBlur={onBlur}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {CURRENCIES.map((code) => (
          <SelectItem key={code} value={code}>
            {code}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
