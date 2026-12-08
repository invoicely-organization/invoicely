import { UNITS, type UnitCode } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { unitShortName } from '../../helpers/units';

interface UnitSelectProps {
  readonly value: UnitCode;
  readonly onChange: (value: UnitCode) => void;
  readonly onBlur?: () => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it (ADR-001 §16). */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// „Мерна единица“ of a product (INV-224 К5): the units of the contract (UNITS of packages/shared, ADR-003 §5) by their
// short names, as the list and the documents show them („бр.“, „час“, „кг“). A child of FormField.
export function UnitSelect({ value, onChange, onBlur, ...field }: UnitSelectProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const unit = UNITS.find((u) => u.code === next);
        if (unit !== undefined) onChange(unit.code);
      }}
    >
      <SelectTrigger {...field} onBlur={onBlur}>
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
