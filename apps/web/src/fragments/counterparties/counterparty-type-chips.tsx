import { useId } from 'react';
import { COUNTERPARTY_TYPES } from '@invoicely/shared';
import { FilterChip } from '../../components/filter-chip';
import { Label } from '../../components/label';
import { t } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';

interface CounterpartyTypeChipsProps {
  readonly value: CounterpartyType;
  readonly onChoose: (type: CounterpartyType) => void;
  /** „Вид“ is said only to a screen reader (the block of a document, where the chips stand under „Нов контрагент“). */
  readonly hideLabel?: boolean;
}

// The four types of a new counterparty as chips (INV-223 К6, INV-226 К5): „Българска фирма“, „Фирма от ЕС“, „Фирма
// извън ЕС“, „Физическо лице“; on its page and in the block of a document.
export function CounterpartyTypeChips({ value, onChoose, hideLabel = false }: CounterpartyTypeChipsProps) {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-2">
      <Label asChild id={labelId} className={hideLabel ? 'sr-only' : undefined}>
        <span>{t('counterparties.type')}</span>
      </Label>
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {COUNTERPARTY_TYPES.map((type) => (
          <FilterChip key={type} pressed={value === type} onClick={() => onChoose(type)}>
            {t(`counterparties.typeName.${type}`)}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}
