import { UNITS, type UnitCode } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { unitShortName } from '../../helpers/units';

interface UnitSelectProps {
  readonly value: UnitCode;
  readonly onChange: (value: UnitCode) => void;
  readonly onBlur?: () => void;
  /** From md up without the arrow, for the narrow unit column of an invoice line. */
  readonly compact?: boolean | undefined;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// „Мерна единица“ of a product: the units of the contract (UNITS of packages/shared) by their
// short names, as the list and the documents show them („бр.“, „час“, „кг“). A child of FormField.
export function UnitSelect({ value, onChange, onBlur, compact, ...field }: UnitSelectProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const unit = UNITS.find((u) => u.code === next);
        if (unit !== undefined) onChange(unit.code);
      }}
    >
      <SelectTrigger {...field} compact={compact} onBlur={onBlur}>
        <SelectValue>{unitShortName(value)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {UNITS.map((unit) => (
          <SelectItem key={unit.code} value={unit.code}>
            {unit.shortName}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
