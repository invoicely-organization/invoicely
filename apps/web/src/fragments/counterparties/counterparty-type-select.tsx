import { COUNTERPARTY_TYPES } from '@invoicely/shared';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { t } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';

interface CounterpartyTypeSelectProps {
  readonly value: CounterpartyType;
  readonly onChange: (value: CounterpartyType) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it (ADR-001 §16). */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// „Вид“ on the card of a counterparty (INV-223 К11; the sketch of the card): one of the four types of the contract.
export function CounterpartyTypeSelect({ value, onChange, ...field }: CounterpartyTypeSelectProps) {
  return (
    <Select value={value} onValueChange={(next) => onChange(COUNTERPARTY_TYPES.find((type) => type === next) ?? value)}>
      <SelectTrigger {...field}>
        <SelectValue>{t(`counterparties.typeName.${value}`)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {COUNTERPARTY_TYPES.map((type) => (
          <SelectItem key={type} value={type}>
            {t(`counterparties.typeName.${type}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
