import { useRef } from 'react';
import { Combobox, type ComboboxOption } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { t } from '../../i18n/t';
import { searchCounterparties, type Counterparty } from '../../services/counterparties';

/** The counterparty chosen in a form: who it is and the number it is known by (the VAT number, else the ЕИК). */
export interface PickedCounterparty {
  readonly id: string;
  readonly name: string;
  readonly identifier: string | null;
  /** A person has no ЕИК: the list says „физическо лице“ in its place (INV-227 К1). */
  readonly isPerson?: boolean | undefined;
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
  /** „+ Добави нов контрагент“, the first row of the list, with the text typed: the form adds the counterparty in itself. */
  readonly onAddNew: (typed: string) => void;
}

export function pickedOf(c: Counterparty): PickedCounterparty {
  return { id: c.id, name: c.name, identifier: c.vatNumber ?? c.eik, isPerson: c.type === 'person' };
}

// One line of the list: „Kunde GmbH“ with „DE999000138“ on its right, or „физическо лице“ for a person (INV-227 К1).
function optionOf(c: PickedCounterparty): ComboboxOption {
  const description = c.identifier ?? (c.isPerson === true ? t('counterparties.typeInLine.person') : undefined);
  return { value: c.id, label: c.name, description };
}

// The choice of a counterparty (INV-223 К14), for „Нова фактура“ and every later form. A click in the field drops the
// list at once (INV-227 К1, К6): „+ Добави нов контрагент“ first, the saved counterparties of the company under it, by
// name. What is typed searches them by name, the name in Latin, ЕИК or VAT number as the list „Контрагенти“ does (the
// server searches; „klient“ finds „Клиент Едно ООД“, К2, К3), and „+ Добави нов контрагент“ hands the text to the form,
// which adds the counterparty in a block in place of the field (INV-226 К1, К2: no window, no page).
export function CounterpartyPicker({ companyId, label, value, onChange, name = 'counterparty', error, onAddNew }: CounterpartyPickerProps) {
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
        listOnClick
        addRow={{ label: () => t('counterparties.addNew'), onSelect: onAddNew }}
        emptyLabel={t('counterparties.noneSaved')}
        noResultsLabel={(query) => t('counterparties.noneFound', { query })}
        placeholder={t('counterparties.pickerPlaceholder')}
      />
    </FormField>
  );
}
