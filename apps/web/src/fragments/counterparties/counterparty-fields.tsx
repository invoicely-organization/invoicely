import type { ComponentProps, ReactNode } from 'react';
import { Checkbox } from '../../components/checkbox';
import { Combobox } from '../../components/combobox';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { SectionLabel } from '../../components/section-label';
import { EU_COUNTRIES_ABROAD, NON_EU_COUNTRIES } from '../../helpers/countries';
import { t } from '../../i18n/t';
import { hasField, type CounterpartyTextField } from './counterparty-values';
import type { CounterpartyForm } from './use-counterparty-form';

// The fields of a counterparty, the same on „Нов контрагент“ and on the card (INV-223): each with its label and its
// error under it (FormField), tied to the state of the form.

interface TextFieldProps extends Omit<ComponentProps<typeof Input>, 'form' | 'value' | 'onChange' | 'type'> {
  readonly form: CounterpartyForm;
  readonly field: Exclude<CounterpartyTextField, 'country'>;
  readonly hint?: string | undefined;
  /** In the place of writing the text into the form: the ЕИК of „Нов контрагент“ is also looked up. */
  readonly onValueChange?: ((value: string) => void) | undefined;
}

export function CounterpartyTextField({ form, field, hint, onValueChange, ...input }: TextFieldProps) {
  const change = onValueChange ?? ((value: string) => form.setText(field, value));
  return (
    <FormField name={field} label={t(`counterparties.field.${field}`)} hint={hint} error={form.errors[field]}>
      <Input type="text" autoComplete="off" value={form.values[field]} onChange={(e) => change(e.target.value)} {...input} />
    </FormField>
  );
}

// „Държава“ (К6): the member states without Bulgaria for a company of the EU, the other countries for one outside it.
function CountryField({ form }: { readonly form: CounterpartyForm }) {
  const countries = form.values.type === 'eu_company' ? EU_COUNTRIES_ABROAD : NON_EU_COUNTRIES;
  const chosen = countries.find((c) => c.code === form.values.country);
  const search = (query: string) => {
    const text = query.toLocaleLowerCase('bg');
    return Promise.resolve(countries.filter((c) => c.name.toLocaleLowerCase('bg').includes(text)).map((c) => ({ value: c.code, label: c.name })));
  };
  return (
    <FormField name="country" label={t('counterparties.field.country')} error={form.errors['country']}>
      <Combobox
        key={form.values.type}
        value={chosen === undefined ? null : { value: chosen.code, label: chosen.name }}
        onChange={(option) => form.setText('country', option?.value ?? '')}
        search={search}
      />
    </FormField>
  );
}

/** The fields that say who the counterparty is, by its type (К6): ЕИК and VAT number, country and VAT number, country
 * and registration number, or none for a person. `vatNumberFooter` stands under the VAT number (the check in VIES of the card).
 * `leading` is a field put first in the same row („Име“ of „Нов контрагент“ in an invoice, INV-226): the row has 3 columns. */
interface IdFieldsProps {
  readonly form: CounterpartyForm;
  readonly vatNumberFooter?: ReactNode;
  readonly onEikChange?: ((value: string) => void) | undefined;
  readonly leading?: ReactNode;
}

export function CounterpartyIdFields({ form, vatNumberFooter, onEikChange, leading }: IdFieldsProps) {
  const { type } = form.values;
  if (leading === undefined && !hasField(type, 'eik') && !hasField(type, 'vatNumber') && !hasField(type, 'registrationNumber')) return null;
  return (
    <div className={leading === undefined ? 'grid items-start gap-4 md:grid-cols-2' : 'grid items-start gap-4 md:grid-cols-3'}>
      {leading}
      {hasField(type, 'eik') && <CounterpartyTextField form={form} field="eik" inputMode="numeric" className="font-mono tabular-nums" onValueChange={onEikChange} />}
      {hasField(type, 'country') && <CountryField form={form} />}
      {hasField(type, 'vatNumber') && (
        <div className="flex flex-col gap-2">
          <CounterpartyTextField
            form={form}
            field="vatNumber"
            className="font-mono tabular-nums"
            placeholder={type === 'bg_company' ? t('counterparties.optional') : undefined}
          />
          {vatNumberFooter}
        </div>
      )}
      {hasField(type, 'registrationNumber') && <CounterpartyTextField form={form} field="registrationNumber" placeholder={t('counterparties.optional')} />}
    </div>
  );
}

interface AddressFieldsProps {
  readonly form: CounterpartyForm;
  readonly title: string;
  /** The address as VIES gave it, in one line: a hint over the fields, which are typed by hand (К4). */
  readonly viesAddress?: string | null | undefined;
  /** The title as a quiet line, not a section label: inside the block „Нов контрагент“ of an invoice (INV-226). */
  readonly quietTitle?: boolean;
}

export function CounterpartyAddressFields({ form, title, viesAddress, quietTitle = false }: AddressFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      {quietTitle ? (
        <h3 className="text-sm text-muted-foreground">{title}</h3>
      ) : (
        <SectionLabel asChild>
          <h2>{title}</h2>
        </SectionLabel>
      )}
      {viesAddress !== undefined && viesAddress !== null && (
        <p className="text-sm text-muted-foreground">{t('counterparties.viesAddress', { address: viesAddress })}</p>
      )}
      <div className="grid items-start gap-4 md:grid-cols-6">
        <div className="md:col-span-2">
          <CounterpartyTextField form={form} field="street" />
        </div>
        <CounterpartyTextField form={form} field="streetNumber" />
        <div className="md:col-span-2">
          <CounterpartyTextField form={form} field="city" />
        </div>
        <CounterpartyTextField form={form} field="postalCode" />
      </div>
    </div>
  );
}

export function RelatedPartyCheckbox({ form }: { readonly form: CounterpartyForm }) {
  return <Checkbox label={t('counterparties.related')} name="related" checked={form.values.related} onChange={(e) => form.setRelated(e.target.checked)} />;
}
