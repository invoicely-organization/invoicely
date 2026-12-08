import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon } from 'lucide-react';
import { COUNTERPARTY_MESSAGES, COUNTERPARTY_TYPES, counterpartyExistsDetailsSchema, type FieldError } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { counterpartyKeys, type CounterpartyType } from '../../services/counterparties';
import { createCounterparty } from '../../services/generated';
import { useIntent } from '../../services/use-intent';
import { CounterpartyDetailsSummary } from './counterparty-details-summary';
import { CounterpartyAddressFields, CounterpartyIdFields, CounterpartyTextField, RelatedPartyCheckbox } from './counterparty-fields';
import { CounterpartyIbans } from './counterparty-ibans';
import { emptyValues, fieldErrorsOfValues, isFormField, newCounterpartyOf } from './counterparty-values';
import { useCounterpartyForm } from './use-counterparty-form';
import { useEikLookup, type EikFound } from './use-eik-lookup';

// The fields on the page while the details are collapsed; an error of any other field opens the details.
const ALWAYS_SHOWN: readonly string[] = ['eik', 'street', 'streetNumber', 'city', 'postalCode'];

interface CounterpartyCreateFormProps {
  readonly companyId: string;
}

// „Нов контрагент“ (INV-223 К3–К10; the approved sketches of the flow): first only „ЕИК“. A right ЕИК brings the name
// and the VAT number from VIES, and the page asks for the address alone, the rest collapsed in one line; without data
// in VIES, or for a counterparty that is not a Bulgarian company, the details open and everything is typed by hand.
// „Запиши“ is the POST of INV-143 with one Idempotency-Key per intent; then the toast and the card of the new one.
export function CounterpartyCreateForm({ companyId }: CounterpartyCreateFormProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useCounterpartyForm(emptyValues('bg_company'));
  const { values, detailsOpen } = form;
  const eik = useEikLookup(
    () => form.showErrors([{ path: 'eik', code: 'INVALID_EIK', message: COUNTERPARTY_MESSAGES.invalidEik }], () => false),
    fillFromVies,
  );
  const intent = useIntent(newCounterpartyOf(values));
  const [existingId, setExistingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const eikField = useRef<HTMLInputElement>(null);
  const existingBox = useRef<HTMLDivElement>(null);

  // What VIES said for the ЕИК in the field; only a Bulgarian company is looked up by ЕИК.
  const vies = values.type === 'bg_company' ? (eik.found?.vies ?? null) : null;
  const fromVies = vies?.status === 'found' && vies.name !== null ? { name: vies.name, address: vies.address } : null;
  // The rest of the form is on the page once VIES answered for the ЕИК, or the details were opened by hand.
  const started = vies !== null || detailsOpen;

  // The page opens with the focus on its only field.
  useEffect(() => {
    eikField.current?.focus();
  }, []);

  // „Контрагентът вече съществува“ is at the top of the form; it takes the focus, so the page goes up to it.
  useEffect(() => {
    if (existingId !== null) existingBox.current?.focus();
  }, [existingId]);

  function fillFromVies(found: EikFound): void {
    if (found.vies.status !== 'found' || found.vies.name === null) return form.setDetailsOpen(true);
    form.setText('name', found.vies.name);
    form.setText('vatNumber', found.vatNumber ?? '');
  }

  function onEikChange(value: string): void {
    // The name and the number VIES gave belong to the ЕИК that was in the field.
    if (fromVies !== null) {
      if (values.name === fromVies.name) form.setText('name', '');
      if (values.vatNumber === (eik.found?.vatNumber ?? '')) form.setText('vatNumber', '');
    }
    form.setText('eik', value);
    setExistingId(null);
    eik.lookup(value);
  }

  function chooseType(type: CounterpartyType): void {
    form.setType(type);
    setExistingId(null);
  }

  function notBulgarian(): void {
    chooseType('eu_company');
    form.setDetailsOpen(true);
  }

  // Each error under its field; one for a field that is not on the form is still said, over „Запиши“.
  function showErrors(fields: readonly FieldError[]): void {
    form.showErrors(
      fields.filter((f) => isFormField(f.path)),
      (path) => !ALWAYS_SHOWN.includes(path),
    );
    setFormError(fields.find((f) => !isFormField(f.path))?.message ?? null);
  }

  async function save(): Promise<void> {
    if (inFlight.current) return;
    const wrong = fieldErrorsOfValues(values);
    if (wrong.length > 0) return showErrors(wrong);
    inFlight.current = true;
    setPending(true);
    setExistingId(null);
    setFormError(null);
    form.clearErrors();
    try {
      const created = await createCounterparty(companyId, newCounterpartyOf(values), { 'Idempotency-Key': intent.key });
      intent.complete();
      queryClient.setQueryData(counterpartyKeys.one(companyId, created.id), created);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      toast(t('counterparties.added', { name: created.name }));
      await navigate({ to: '/c/$companyId/counterparties/$counterpartyId', params: { companyId, counterpartyId: created.id } });
    } catch (error) {
      const existing = error instanceof ApiError && error.code === 'COUNTERPARTY_EXISTS' ? counterpartyExistsDetailsSchema.safeParse(error.details) : null;
      if (existing?.success === true) setExistingId(existing.data.existingId);
      else if (error instanceof ApiError && error.fields.length > 0) showErrors(error.fields);
      else setFormError(error instanceof ApiError ? error.message : t('counterparties.saveFailed'));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save();
  }

  const nameHint = fromVies !== null && values.name === fromVies.name ? t('counterparties.fromVies') : undefined;

  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={onSubmit}>
      {existingId !== null && (
        <Alert ref={existingBox} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p>{t('counterparties.exists')}</p>
            <Link
              to="/c/$companyId/counterparties/$counterpartyId"
              params={{ companyId, counterpartyId: existingId }}
              className="font-medium underline underline-offset-4 hover:no-underline"
            >
              {t('counterparties.toExisting')}
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {detailsOpen ? (
        <>
          <div role="group" aria-label={t('counterparties.type')} className="flex flex-wrap gap-2">
            {COUNTERPARTY_TYPES.map((type) => (
              <FilterChip key={type} pressed={values.type === type} onClick={() => chooseType(type)}>
                {t(`counterparties.typeName.${type}`)}
              </FilterChip>
            ))}
          </div>
          {vies !== null && vies.status !== 'found' && (
            <Alert variant="warning">
              <CircleAlertIcon aria-hidden="true" />
              <AlertDescription>
                <p>{t(vies.status === 'not_found' ? 'counterparties.viesNoData' : 'counterparties.viesDown')}</p>
              </AlertDescription>
            </Alert>
          )}
          <CounterpartyIdFields form={form} onEikChange={onEikChange} />
          <div className="grid items-start gap-4 md:grid-cols-2">
            <CounterpartyTextField form={form} field="name" hint={nameHint} />
            <CounterpartyTextField form={form} field="nameLatin" placeholder={t('counterparties.optional')} />
          </div>
          <CounterpartyAddressFields form={form} title={t('counterparties.address')} viesAddress={fromVies?.address} />
          <CounterpartyIbans form={form} />
          <RelatedPartyCheckbox form={form} />
          {fromVies !== null && (
            <div>
              <Button type="button" variant="link" size="inline" onClick={() => form.setDetailsOpen(false)}>
                {t('counterparties.hideDetails')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="md:max-w-sm">
            <CounterpartyTextField
              ref={eikField}
              form={form}
              field="eik"
              hint={eik.pending ? t('counterparties.checking') : started ? undefined : t('counterparties.eikHint')}
              inputMode="numeric"
              placeholder={t('counterparties.eikPlaceholder')}
              className="font-mono tabular-nums"
              onValueChange={onEikChange}
            />
          </div>
          {fromVies === null ? (
            <div>
              <Button type="button" variant="link" size="inline" onClick={notBulgarian}>
                {t('counterparties.notBulgarian')}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1 rounded-xl bg-muted px-4.5 py-3.5">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <span>{values.name}</span>
                  {nameHint !== undefined && <StatusBadge tone="neutral" label={nameHint} />}
                </p>
                {values.vatNumber !== '' && (
                  <p className="font-mono text-sm text-muted-foreground">{t('counterparties.vatLine', { vatNumber: values.vatNumber })}</p>
                )}
              </div>
              <CounterpartyAddressFields form={form} title={t('counterparties.invoiceAddress')} viesAddress={fromVies.address} />
              <CounterpartyDetailsSummary
                values={values}
                withType
                changeLabel={t('counterparties.changeDetails')}
                onChange={() => form.setDetailsOpen(true)}
              />
            </>
          )}
        </>
      )}

      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex justify-end border-t pt-5">
        <Button type="submit" disabled={!started || pending} aria-busy={pending}>
          {t('counterparties.save')}
        </Button>
      </div>
    </form>
  );
}
