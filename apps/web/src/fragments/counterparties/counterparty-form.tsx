import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { fieldId } from '../../components/form-field';
import { toast } from '../../components/toast';
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard';
import { formatTimeSofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import type { Counterparty } from '../../services/counterparties';
import {
  CounterpartyAddressFields,
  CounterpartyDetailsSummary,
  CounterpartyEikField,
  CounterpartyIbans,
  CounterpartyIdFields,
  CounterpartyNameField,
  CounterpartyTextField,
  CounterpartyTypeChips,
  CounterpartyViesCheck,
  RelatedPartyCheckbox,
  ViesCompanyBox,
} from './counterparty-fields';
import { useCounterpartyForm, type CounterpartyFormState } from './use-counterparty-form';

// The one form of a counterparty, in two places: the page „Нов контрагент“ and the card of a counterparty (the same
// form, filled, with „Запиши“ of the changes). A new one asks first for the ЕИК alone; a right ЕИК brings the name, the VAT
// number and the address from VIES, and the rest is collapsed in one line; without data in VIES, or for a counterparty
// that is not a Bulgarian company, the details open and everything is typed by hand.

interface CounterpartyFormProps {
  readonly companyId: string;
  /** The card: the counterparty to change. Without it the page is „Нов контрагент“. */
  readonly counterparty?: Counterparty | undefined;
}

// On its own page: „Запиши“ is the one main action. A new one goes to its card with a toast; a change stays with
// „Записано“. A change of a colleague meanwhile is said in a line over „Запиши“, not in a dialog.
export function CounterpartyForm({ companyId, counterparty }: CounterpartyFormProps) {
  const navigate = useNavigate();
  const form = useCounterpartyForm(companyId, { counterparty });
  const [leaving, setLeaving] = useState(false);
  const isNew = counterparty === undefined;
  const ready = !isNew || form.vies !== null || form.detailsOpen;

  // A new one opens with the focus on its only field.
  useEffect(() => {
    if (isNew) document.getElementById(fieldId('eik'))?.focus();
  }, [isNew]);

  async function submit(): Promise<void> {
    const written = await form.save();
    if (written === null) return;
    if (!isNew) return toast(t('counterparties.saved'));
    toast(t('counterparties.added', { name: written.name }));
    flushSync(() => setLeaving(true)); // the page is left for the card: nothing typed is lost, so no question
    await navigate({ to: '/c/$companyId/counterparties/$counterpartyId', params: { companyId, counterpartyId: written.id } });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void submit();
  }

  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={onSubmit}>
      <ExistsAlert form={form}>
        {form.existingId !== null && (
          <Link
            to="/c/$companyId/counterparties/$counterpartyId"
            params={{ companyId, counterpartyId: form.existingId }}
            className="font-medium underline underline-offset-4 hover:no-underline"
          >
            {t('counterparties.toExisting')}
          </Link>
        )}
      </ExistsAlert>
      <FormFields companyId={companyId} form={form} />
      {form.changedMeanwhile !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{t('counterparties.changedMeanwhile', { who: form.changedMeanwhile.who, time: formatTimeSofia(form.changedMeanwhile.at) })}</p>
          </AlertDescription>
        </Alert>
      )}
      {/* What is typed and not saved asks before the page is left. */}
      <UnsavedChangesGuard dirty={!leaving && form.dirty} />
      <FormError form={form} />
      <div className="flex justify-end border-t pt-5">
        <Button type="submit" disabled={!ready || form.saving} aria-busy={form.saving}>
          {t('counterparties.save')}
        </Button>
      </div>
    </form>
  );
}

// „Контрагентът вече съществува.“ with the way to it: at the top of the form; it takes the
// focus, so the page goes up to it.
function ExistsAlert({ form, children }: { readonly form: CounterpartyFormState; readonly children: ReactNode }) {
  const alert = useRef<HTMLDivElement>(null);
  const { existingId } = form;

  useEffect(() => {
    if (existingId !== null) alert.current?.focus();
  }, [existingId]);

  if (existingId === null) return null;
  return (
    <Alert ref={alert} tabIndex={-1} variant="destructive" className="outline-none">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p>{t('counterparties.exists')}</p>
        {children}
      </AlertDescription>
    </Alert>
  );
}

// What stopped the save and belongs to no field.
function FormError({ form }: { readonly form: CounterpartyFormState }) {
  if (form.formError === null) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {form.formError}
    </p>
  );
}

// On the page „Нов контрагент“ and on the card.
function FormFields({ companyId, form }: { readonly companyId: string; readonly form: CounterpartyFormState }) {
  const { values, detailsOpen, fromVies, vies, saved } = form;
  const isNew = saved === null;
  const openDetails = () => form.setDetailsOpen(true);

  // A new one: first the ЕИК alone; once VIES knows the company, its name and VAT number in a line,
  // the address in its fields and the rest collapsed.
  if (isNew && !detailsOpen) {
    return (
      <>
        <div className="md:max-w-sm">
          <CounterpartyEikField
            form={form}
            hint={form.checking ? t('counterparties.checking') : vies === null ? t('counterparties.eikHint') : undefined}
            placeholder={t('counterparties.eikPlaceholder')}
          />
        </div>
        {fromVies === null ? (
          <div>
            <Button
              type="button"
              variant="link"
              size="inline"
              onClick={() => {
                form.chooseType('eu_company');
                openDetails();
              }}
            >
              {t('counterparties.notBulgarian')}
            </Button>
          </div>
        ) : (
          <>
            <ViesCompanyBox form={form} />
            <CounterpartyAddressFields
              form={form}
              title={fromVies.address === null ? t('counterparties.invoiceAddress') : t('counterparties.invoiceAddressFromVies')}
            />
            <CounterpartyDetailsSummary values={values} withType changeLabel={t('counterparties.changeDetails')} onChange={openDetails} />
          </>
        )}
      </>
    );
  }

  // Everything: a new one with its details open, and the card, which keeps the Latin name, the accounts
  // and „Свързано лице“ collapsed. The check in VIES is of the number the server keeps: a number changed in the field is
  // saved first.
  const canCheckVies = saved !== null && saved.vatNumber !== null && values.type === saved.type && values.vatNumber.trim() === saved.vatNumber;
  return (
    <>
      <CounterpartyTypeChips value={values.type} onChoose={form.chooseType} />
      {isNew && vies !== null && vies.status !== 'found' && (
        <Alert variant="warning">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{t(vies.status === 'not_found' ? 'counterparties.viesNoData' : 'counterparties.viesDown')}</p>
          </AlertDescription>
        </Alert>
      )}
      <CounterpartyIdFields
        form={form}
        eikHint={isNew && form.checking ? t('counterparties.checking') : undefined}
        vatNumberFooter={canCheckVies ? <CounterpartyViesCheck companyId={companyId} form={form} /> : undefined}
      />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <CounterpartyNameField form={form} />
        {detailsOpen && <CounterpartyTextField form={form} field="nameLatin" placeholder={t('counterparties.optional')} />}
      </div>
      <CounterpartyAddressFields form={form} title={t('counterparties.address')} />
      {detailsOpen ? (
        <>
          <CounterpartyIbans form={form} />
          <RelatedPartyCheckbox form={form} />
          {(!isNew || fromVies !== null) && (
            <div>
              <Button type="button" variant="link" size="inline" onClick={() => form.setDetailsOpen(false)}>
                {t('counterparties.hideDetails')}
              </Button>
            </div>
          )}
        </>
      ) : (
        <CounterpartyDetailsSummary values={values} withType={false} changeLabel={t('counterparties.changeCardDetails')} onChange={openDetails} />
      )}
    </>
  );
}
