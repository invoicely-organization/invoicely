import { useRef, useState } from 'react';
import { isValidEik, vatNumberOf } from '@invoicely/shared';
import { Combobox, type ComboboxOption } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { t } from '../../i18n/t';
import { foundOf, type EikFound } from '../../services/companies';
import { searchCounterparties, type Counterparty } from '../../services/counterparties';
import { lookupEik } from '../../services/generated';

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
  /** The row „от VIES“ chosen (INV-228 К5): the form adds that company in the block of a new counterparty, filled. */
  readonly onFromVies: (found: EikFound) => void;
}

// The prefix of a Bulgarian VAT number before the ЕИК, typed in either case.
const BG_PREFIX = /^bg/i;

// The ЕИК a search text is when it is a whole one with the right check digit: 9 or 13 digits, with or without „BG“
// before them (INV-228 К2); null for any other text.
function wholeEikOf(text: string): string | null {
  const eik = text.replace(BG_PREFIX, '');
  return isValidEik(eik) ? eik : null;
}

// The company VIES knows by a right ЕИК (INV-228 К2): its name and what the block of a new counterparty is filled with.
interface ViesCompany {
  readonly name: string;
  readonly found: EikFound;
}

// What VIES knows of a right ЕИК: null for an ЕИК VIES calls not valid, one it has no name for, and when it does not
// answer in its 5 seconds (К4).
async function viesCompanyOf(eik: string, signal?: AbortSignal): Promise<ViesCompany | null> {
  // An api or a VIES that does not answer is the same for the list as a VIES that knows nothing: no row (К4).
  const answer = await lookupEik(eik, signal === undefined ? {} : { signal }).catch(() => null);
  if (answer === null || !answer.valid) return null;
  const found = foundOf(eik, answer);
  return found.vies.status === 'found' && found.vies.name !== null ? { name: found.vies.name, found } : null;
}

// The row of a company of VIES: its name with the tag „от VIES“ and its VAT number on the right (the sketch 1-eik-vies).
function viesOptionOf({ name, found }: ViesCompany): ComboboxOption {
  return { value: `vies:${found.eik}`, label: name, description: found.vatNumber ?? found.eik, tag: t('counterparties.fromVies') };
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
// which adds the counterparty in a block in place of the field (INV-226 К1, К2: no window, no page). A whole ЕИК that
// no saved counterparty has is asked from VIES at once, and the company VIES knows is a row with the tag „от VIES“
// (INV-228 К2–К4); chosen, it opens the block filled with what VIES gave.
export function CounterpartyPicker({ companyId, label, value, onChange, name = 'counterparty', error, onAddNew, onFromVies }: CounterpartyPickerProps) {
  // The counterparties of the last search, by id: the list gives back only the id of the chosen one.
  const found = useRef(new Map<string, PickedCounterparty>());
  // The company of VIES of the last search, by the value of its row.
  const fromVies = useRef(new Map<string, EikFound>());
  // The ЕИК asked from VIES now: „Търся във VIES…“ shows only then, never for a saved one (К2, К3).
  const [askingVies, setAskingVies] = useState<string | null>(null);

  async function search(query: string, signal?: AbortSignal): Promise<readonly ComboboxOption[]> {
    const saved = await searchCounterparties(companyId, query, signal);
    const items = saved.map(pickedOf);
    found.current = new Map(items.map((item) => [item.id, item]));
    fromVies.current = new Map();
    const options = items.map(optionOf);
    const eik = wholeEikOf(query);
    // К3: the ЕИК of a saved counterparty (or its VAT number) is that counterparty alone; VIES is not asked.
    if (eik === null || saved.some((c) => c.eik === eik || c.vatNumber === vatNumberOf(eik))) return options;
    setAskingVies(eik);
    const company = await viesCompanyOf(eik, signal).finally(() => setAskingVies((asked) => (asked === eik ? null : asked)));
    if (company === null) return options;
    const row = viesOptionOf(company);
    fromVies.current = new Map([[row.value, company.found]]);
    return [...options, row];
  }

  function choose(option: ComboboxOption | null): void {
    const company = option === null ? undefined : fromVies.current.get(option.value);
    if (company !== undefined) onFromVies(company);
    else onChange(option === null ? null : (found.current.get(option.value) ?? null));
  }

  return (
    <FormField name={name} label={label} error={error}>
      <Combobox
        value={value === null ? null : optionOf(value)}
        onChange={choose}
        search={search}
        pendingLabel={askingVies === null ? undefined : t('counterparties.checking')}
        activeIfOne={(query) => wholeEikOf(query) !== null}
        listOnClick
        addRow={{ label: () => t('counterparties.addNew'), onSelect: onAddNew }}
        emptyLabel={t('counterparties.noneSaved')}
        noResultsLabel={(query) => t('counterparties.noneFound', { query })}
        placeholder={t('counterparties.pickerPlaceholder')}
      />
    </FormField>
  );
}
