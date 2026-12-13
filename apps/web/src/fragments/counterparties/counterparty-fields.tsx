import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { COUNTERPARTY_MESSAGES, COUNTERPARTY_TYPES, ibanInputSchema } from '@invoicely/shared';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { Combobox } from '../../components/combobox';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { FilterChip } from '../../components/filter-chip';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { Label } from '../../components/label';
import { SectionLabel } from '../../components/section-label';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import { ApiError } from '../../helpers/api-error';
import { EU_COUNTRIES_ABROAD, NON_EU_COUNTRIES } from '../../helpers/countries';
import { formatDateSofia, formatTimeSofia } from '../../helpers/date';
import { groupedIban } from '../../helpers/iban';
import { t } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';
import { checkCounterpartyVies } from '../../services/generated';
import { useIntent } from '../../services/use-intent';
import { hasField, type CounterpartyTextField, type CounterpartyValues } from './counterparty-values';
import type { CounterpartyFormState } from './use-counterparty-form';

// The fields of the one form of a counterparty (`counterparty-form.tsx`): each with its label and its error under it
// (FormField), tied to its state (`use-counterparty-form.ts`).

interface TextFieldProps extends Omit<ComponentProps<typeof Input>, 'form' | 'value' | 'onChange' | 'type'> {
  readonly form: CounterpartyFormState;
  readonly field: Exclude<CounterpartyTextField, 'country'>;
  /** Another label than the field's own (the short „Пощ. код“ of the block of an invoice). */
  readonly label?: string | undefined;
  readonly hint?: string | undefined;
  /** In the place of writing the text into the form: the ЕИК of a new counterparty is also looked up. */
  readonly onValueChange?: ((value: string) => void) | undefined;
}

export function CounterpartyTextField({ form, field, label, hint, onValueChange, ...input }: TextFieldProps) {
  const change = onValueChange ?? ((value: string) => form.setText(field, value));
  return (
    <FormField name={field} label={label ?? t(`counterparties.field.${field}`)} hint={hint} error={form.errors[field]}>
      <Input type="text" autoComplete="off" value={form.values[field]} onChange={(e) => change(e.target.value)} {...input} />
    </FormField>
  );
}

// „Държава“ (INV-223 К6): the member states without Bulgaria for a company of the EU, the other countries for one outside it.
function CountryField({ form }: { readonly form: CounterpartyFormState }) {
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

/** The fields that say who the counterparty is, by its type (INV-223 К6): ЕИК and VAT number, country and VAT number,
 * country and registration number, or none for a person. `vatNumberFooter` stands under the VAT number (the check in
 * VIES of the card). `leading` is a field put first in the same row („Име“ of „Нов контрагент“ in an invoice, INV-226):
 * the row has 3 columns. */
interface IdFieldsProps {
  readonly form: CounterpartyFormState;
  readonly eikHint?: string | undefined;
  readonly vatNumberFooter?: ReactNode;
  readonly leading?: ReactNode;
}

export function CounterpartyIdFields({ form, eikHint, vatNumberFooter, leading }: IdFieldsProps) {
  const { type } = form.values;
  if (leading === undefined && !hasField(type, 'eik') && !hasField(type, 'vatNumber') && !hasField(type, 'registrationNumber')) return null;
  return (
    <div className={cn('grid items-start gap-4', leading === undefined ? 'md:grid-cols-2' : 'md:grid-cols-3')}>
      {leading}
      {hasField(type, 'eik') && <CounterpartyEikField form={form} hint={eikHint} />}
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

interface EikFieldProps {
  readonly form: CounterpartyFormState;
  readonly hint?: string | undefined;
  readonly placeholder?: string | undefined;
}

// The ЕИК: digits of one width; a new counterparty asks VIES for it as soon as it is whole (`changeEik`, INV-223 К3).
export function CounterpartyEikField({ form, hint, placeholder }: EikFieldProps) {
  return (
    <CounterpartyTextField
      form={form}
      field="eik"
      hint={hint}
      placeholder={placeholder}
      inputMode="numeric"
      className="font-mono tabular-nums"
      onValueChange={form.changeEik}
    />
  );
}

// The name, with „от VIES“ under it while it is the one VIES gave.
export function CounterpartyNameField({ form }: { readonly form: CounterpartyFormState }) {
  return <CounterpartyTextField form={form} field="name" hint={form.nameFromVies ? t('counterparties.fromVies') : undefined} />;
}

// The company VIES gave for the ЕИК (INV-223 К4, INV-227 К5): its name with „от VIES“ and its numbers in a line. In the
// block of an invoice it is a white box on the tint and says the ЕИК too, whose field is gone (the sketch 2б of „Нова
// фактура“); on the page the ЕИК field stays above it.
export function ViesCompanyBox({ form, inBlock }: { readonly form: CounterpartyFormState; readonly inBlock: boolean }) {
  const { name, eik, vatNumber } = form.values;
  let numbers: string | null = vatNumber === '' ? null : t('counterparties.vatLine', { vatNumber });
  if (inBlock) numbers = vatNumber === '' ? t('counterparties.eikLine', { eik }) : t('counterparties.eikVatLine', { eik, vatNumber });
  return (
    <div className={cn('flex flex-col gap-1 rounded-xl px-4.5 py-3.5', inBlock ? 'bg-card' : 'bg-muted')}>
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <span>{name}</span>
        {form.nameFromVies && <StatusBadge tone="neutral" label={t('counterparties.fromVies')} />}
      </p>
      {numbers !== null && <p className="font-mono text-sm text-muted-foreground">{numbers}</p>}
    </div>
  );
}

interface AddressFieldsProps {
  readonly form: CounterpartyFormState;
  readonly title: string;
  /** Inside the block „Нов контрагент“ of an invoice (INV-226): the title as a quiet line, not a section label, and the
   * short „Пощ. код“ of the approved sketches 2б and 2в, so the four fields stay in one row (INV-227 К13). */
  readonly compact: boolean;
}

export function CounterpartyAddressFields({ form, title, compact }: AddressFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      {compact ? (
        <h3 className="text-sm text-muted-foreground">{title}</h3>
      ) : (
        <SectionLabel asChild>
          <h2>{title}</h2>
        </SectionLabel>
      )}
      <div className="grid items-start gap-4 md:grid-cols-6">
        <div className="md:col-span-2">
          <CounterpartyTextField form={form} field="street" />
        </div>
        <CounterpartyTextField form={form} field="streetNumber" />
        <div className="md:col-span-2">
          <CounterpartyTextField form={form} field="city" />
        </div>
        <CounterpartyTextField form={form} field="postalCode" label={compact ? t('counterparties.field.postalCodeShort') : undefined} />
      </div>
    </div>
  );
}

export function RelatedPartyCheckbox({ form }: { readonly form: CounterpartyFormState }) {
  return <Checkbox label={t('counterparties.related')} name="related" checked={form.values.related} onChange={(e) => form.setRelated(e.target.checked)} />;
}

interface TypeChipsProps {
  readonly value: CounterpartyType;
  readonly onChoose: (type: CounterpartyType) => void;
  /** „Вид“ is said only to a screen reader (the block of an invoice, where the chips stand under „Нов контрагент“). */
  readonly hideLabel?: boolean;
}

// The four types as chips (INV-223 К6, INV-226 К5): „Българска фирма“, „Фирма от ЕС“, „Фирма извън ЕС“, „Физическо лице“.
export function CounterpartyTypeChips({ value, onChoose, hideLabel = false }: TypeChipsProps) {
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

// „Банкови сметки“ (INV-223 К10): the accounts added so far, each with „Махни“, and one field with „Добави IBAN“. The
// IBAN is checked by the rule of the contract (`ibanInputSchema`: without spaces, in capitals, ISO 13616) when it is
// added; the accounts go to the server with „Запиши“ of the form.
export function CounterpartyIbans({ form }: { readonly form: CounterpartyFormState }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const { ibans } = form.values;

  function add(): void {
    const parsed = ibanInputSchema.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? COUNTERPARTY_MESSAGES.invalidIban);
    if (ibans.includes(parsed.data)) return setError(COUNTERPARTY_MESSAGES.ibanTwice);
    form.setIbans([...ibans, parsed.data]);
    setText('');
    setError(undefined);
  }

  // Enter in the field adds the account; it does not save the form.
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionLabel asChild>
        <h2>{t('counterparties.ibans')}</h2>
      </SectionLabel>
      {ibans.length > 0 && (
        <ul className="flex flex-col gap-1">
          {ibans.map((iban) => (
            <li key={iban} className="flex flex-wrap items-center gap-3">
              <span className="font-mono tabular-nums">{groupedIban(iban)}</span>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                aria-label={t('counterparties.removeIban', { iban: groupedIban(iban) })}
                onClick={() => form.setIbans(ibans.filter((other) => other !== iban))}
              >
                {t('counterparties.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 md:max-w-sm">
          <FormField name="iban" label={t('counterparties.iban')} error={error}>
            <Input
              type="text"
              autoComplete="off"
              className="font-mono tabular-nums"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
              onKeyDown={onKeyDown}
            />
          </FormField>
        </div>
        <Button type="button" variant="outline" className="mt-6" onClick={add}>
          {t('counterparties.addIban')}
        </Button>
      </div>
    </div>
  );
}

interface DetailsSummaryProps {
  readonly values: CounterpartyValues;
  /** A new counterparty says the type too; on the card the type is on the page. */
  readonly withType: boolean;
  /** The text of the link that opens the details, e.g. „Промени вид, име, латиница, сметки“. */
  readonly changeLabel: string;
  readonly onChange: () => void;
}

// The details while they are collapsed (INV-223 К4, К11; the rule "details hidden" of the flow sketches): one muted line
// that says what they hold now, and the link that opens them.
export function CounterpartyDetailsSummary({ values, withType, changeLabel, onChange }: DetailsSummaryProps) {
  const nameLatin = values.nameLatin.trim();
  const parts: ReactNode[] = [
    nameLatin === '' ? t('counterparties.summary.noNameLatin') : t('counterparties.summary.nameLatin', { name: nameLatin }),
    ibansPart(values),
    t(values.related ? 'counterparties.summary.related' : 'counterparties.summary.notRelated'),
  ];
  if (withType) parts.unshift(typePart(values));
  return <DetailsSummary label={t('counterparties.details')} parts={parts} changeLabel={changeLabel} onChange={onChange} />;
}

// The line of the block of an invoice (INV-226, the sketches 2б and 2в): the type and the accounts, in the tinted block
// without a box of its own; the block asks for neither the Latin name nor „Свързано лице“.
export function CounterpartyBlockSummary({ values, onChange }: { readonly values: CounterpartyValues; readonly onChange: () => void }) {
  return <DetailsSummary label={t('counterparties.details')} parts={[typePart(values), ibansPart(values)]} changeLabel={t('counterparties.changeNew')} onChange={onChange} inline />;
}

function typePart(values: CounterpartyValues): ReactNode {
  return <SummaryValue key="type" label={t('counterparties.summary.type')} value={t(`counterparties.typeInLine.${values.type}`)} />;
}

function ibansPart(values: CounterpartyValues): string {
  return values.ibans.length === 0 ? t('counterparties.summary.noIbans') : t('counterparties.summary.ibans', { n: values.ibans.length });
}

// The check of the VAT number in VIES, under the number on the card (INV-223 К11): the last answer with its day and
// hour, and „Провери във VIES“, which asks again. The api keeps every answer as evidence (INV-143); when VIES does not
// answer nothing is kept and the line says to try again.
export function CounterpartyViesCheck({ companyId, form }: { readonly companyId: string; readonly form: CounterpartyFormState }) {
  const { saved } = form;
  const intent = useIntent(saved?.vatNumber);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  if (saved === null) return null;
  const last = saved.lastViesCheck;

  async function check(id: string): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    try {
      const { valid, checkedAt, returnedName } = await checkCounterpartyVies(companyId, id, { 'Idempotency-Key': intent.key });
      if (form.saved !== null) form.keepSaved({ ...form.saved, lastViesCheck: { valid, checkedAt, returnedName } });
    } catch (error) {
      // What the api says for a number it cannot check; VIES that does not answer, and an api that does not, read the same.
      const refused = error instanceof ApiError && error.status < 500;
      setFailure(refused ? error.message : t('counterparties.viesRetry'));
    } finally {
      // The next press is a new check, with a key of its own.
      intent.complete();
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-live="polite">
      {failure !== null && <StatusBadge tone="warning" label={failure} />}
      {failure === null && last !== null && (
        <StatusBadge
          tone={last.valid ? 'success' : 'error'}
          label={t(last.valid ? 'counterparties.viesValid' : 'counterparties.viesInvalid', {
            date: formatDateSofia(last.checkedAt),
            time: formatTimeSofia(last.checkedAt),
          })}
        />
      )}
      <Button type="button" variant="link" size="inline" disabled={pending} aria-busy={pending} onClick={() => void check(saved.id)}>
        {t('counterparties.viesCheck')}
      </Button>
    </div>
  );
}
