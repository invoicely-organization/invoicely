import { useRef } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Combobox, type ComboboxOption } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { t } from '../../i18n/t';
import { searchCounterparties, type Counterparty } from '../../services/counterparties';

/** The counterparty chosen in a form: who it is and the number it is known by (the VAT number, else the ЕИК). */
export interface PickedCounterparty {
  readonly id: string;
  readonly name: string;
  readonly identifier: string | null;
}

interface CounterpartyPickerProps {
  readonly companyId: string;
  /** The label of the field in the form that uses it, e.g. „Получател“. */
  readonly label: string;
  readonly value: PickedCounterparty | null;
  readonly onChange: (value: PickedCounterparty | null) => void;
  /** The name of the field in that form (the `path` of an error from the api). */
  readonly name?: string;
  /** The error of the field, e.g. „Избери контрагент“. */
  readonly error?: string | undefined;
}

function pickedOf(c: Counterparty): PickedCounterparty {
  return { id: c.id, name: c.name, identifier: c.vatNumber ?? c.eik };
}

// One line of the list: „Kunde GmbH · DE999000138“.
function optionOf(c: PickedCounterparty): ComboboxOption {
  return { value: c.id, label: c.identifier === null ? c.name : t('counterparties.pickerOption', { name: c.name, identifier: c.identifier }) };
}

// The choice of a counterparty (INV-223 К14), for „Нова фактура“ and every later form: a field that searches the
// counterparties of the company by name, ЕИК or VAT number as the list does (the server searches; „кун“ finds „Kunde“),
// chosen with the arrows and Enter. With no results „Добави нов контрагент“ leads to „Нов контрагент“.
export function CounterpartyPicker({ companyId, label, value, onChange, name = 'counterparty', error }: CounterpartyPickerProps) {
  const navigate = useNavigate();
  // The counterparties of the last search, by id: the list gives back only the id of the chosen one.
  const found = useRef(new Map<string, PickedCounterparty>());

  async function search(query: string, signal?: AbortSignal): Promise<readonly ComboboxOption[]> {
    const items = (await searchCounterparties(companyId, query, signal)).map(pickedOf);
    found.current = new Map(items.map((item) => [item.id, item]));
    return items.map(optionOf);
  }

  return (
    <FormField name={name} label={label} error={error}>
      <Combobox
        value={value === null ? null : optionOf(value)}
        onChange={(option) => onChange(option === null ? null : (found.current.get(option.value) ?? null))}
        search={search}
        addNewLabel={t('counterparties.addNew')}
        onAddNew={() => void navigate({ to: '/c/$companyId/counterparties/new', params: { companyId } })}
      />
    </FormField>
  );
}
