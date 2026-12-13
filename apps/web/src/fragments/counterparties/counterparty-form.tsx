import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { fieldId } from '../../components/form-field';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard';
import { formatTimeSofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import type { Counterparty } from '../../services/counterparties';
import {
  CounterpartyAddressFields,
  CounterpartyBlockSummary,
  CounterpartyDetailsSummary,
  CounterpartyIbans,
  CounterpartyIdFields,
  CounterpartyTextField,
  CounterpartyTypeChips,
  CounterpartyViesCheck,
  RelatedPartyCheckbox,
} from './counterparty-fields';
import { useCounterpartyForm, type CounterpartyFormState } from './use-counterparty-form';

// The one form of a counterparty (INV-223, INV-226, INV-227, INV-228), in three places: the page „Нов контрагент“, the
// card of a counterparty (the same form, filled, with „Запиши“ of the changes) and the block „Нов контрагент“ of „Нова
// фактура“ (written with the invoice). A new one asks first for the ЕИК alone; a right ЕИК brings the name, the VAT
// number and the address from VIES, and the rest is collapsed in one line; without data in VIES, or for a counterparty
// that is not a Bulgarian company, the details open and everything is typed by hand.

interface CounterpartyFormProps {
  readonly companyId: string;
  /** The card: the counterparty to change. Without it the page is „Нов контрагент“. */
  readonly counterparty?: Counterparty | undefined;
}

// On its own page: „Запиши“ is the one main action. A new one goes to its card with a toast; a change stays with
// „Записано“. A change of a colleague meanwhile is said in a line over „Запиши“ (ADR-002 §8), not in a dialog.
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
      {/* What is typed and not saved asks before the page is left (ADR-001 §3). */}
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

interface CounterpartyInvoiceBlockProps {
  /** The state is the invoice's: it reads the type for the VAT of the lines and writes the counterparty at „Издай“. */
  readonly form: CounterpartyFormState;
  /** „Откажи“ or Esc (INV-226 К7): the invoice closes the block and empties „Контрагент“. */
  readonly onCancel: () => void;
  /** „Избери го“ of „Контрагентът вече съществува.“ (INV-226 К8): the invoice takes the counterparty that exists. */
  readonly onChooseExisting: (counterparty: Counterparty) => void;
}

// In „Нова фактура“, in place of „Контрагент“ (INV-226 К2 to К8, INV-227 К5): the same form in a block with
// „Откажи“, without „Запиши“; the counterparty is written into „Контрагенти“ when the invoice is saved or issued.
export function CounterpartyInvoiceBlock({ form, onCancel, onChooseExisting }: CounterpartyInvoiceBlockProps) {
  const headingId = useId();
  const box = useRef<HTMLElement>(null);
  // The block opens on the ЕИК when it asks for it alone, else on itself.
  const opensOnEik = useRef(form.eikAlone);

  useEffect(() => {
    const eik = opensOnEik.current ? document.getElementById(fieldId('eik')) : null;
    (eik ?? box.current)?.focus();
  }, []);

  // Esc closes the block, unless it closes an open list of a field inside it.
  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target instanceof HTMLElement && event.target.getAttribute('aria-expanded') === 'true') return;
    event.preventDefault();
    onCancel();
  }

  async function chooseExisting(): Promise<void> {
    const existing = await form.existing();
    if (existing !== null) onChooseExisting(existing);
  }

  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-4 rounded-xl bg-muted p-card outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={headingId} className="font-semibold">
          {t('counterparties.newTitle')}
        </h2>
        <Button type="button" variant="link" size="inline" onClick={onCancel}>
          {t('form.confirmCancel')}
        </Button>
      </div>
      <ExistsAlert form={form}>
        <Button type="button" variant="link" size="inline" onClick={() => void chooseExisting()}>
          {t('counterparties.chooseExisting')}
        </Button>
      </ExistsAlert>
      <BlockFields form={form} />
      <FormError form={form} />
      <p className="text-sm text-muted-foreground">{t('counterparties.savedWithInvoice')}</p>
    </section>
  );
}

// „Контрагентът вече съществува.“ with the way to it (INV-223 К9, INV-226 К8): at the top of the form; it takes the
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

// The block of an invoice (INV-226 К2 to К8, INV-227 К5, К13; the sketches of „Нова фактура“ 2 to 2г): the type only
// when it is asked (from an empty field or a name, and after „Промени“), the ЕИК alone from an empty field, then the
// company VIES gave in a line, or the name, the ЕИК and the VAT number in one row, the address of the invoice and the
// type collapsed in a line. The Latin name, the accounts and „Свързано лице“ are on the card.
function BlockFields({ form }: { readonly form: CounterpartyFormState }) {
  const { values, detailsOpen, fromVies, vies } = form;
  const nameFromVies = fromVies !== null && values.name === fromVies.name;
  return (
    <>
      {detailsOpen && <CounterpartyTypeChips value={values.type} onChoose={form.chooseType} hideLabel />}
      {form.eikAlone ? (
        <div className="md:max-w-sm">
          <CounterpartyTextField
            form={form}
            field="eik"
            hint={form.checking ? t('counterparties.checking') : t('counterparties.eikHint')}
            inputMode="numeric"
            className="font-mono tabular-nums"
            onValueChange={form.changeEik}
          />
        </div>
      ) : (
        <>
          {form.checking && <p className="text-sm text-muted-foreground">{t('counterparties.checking')}</p>}
          {vies !== null && vies.status !== 'found' && <p>{t(vies.status === 'not_found' ? 'counterparties.viesNoData' : 'counterparties.viesDown')}</p>}
          {fromVies !== null && !detailsOpen ? (
            <div className="flex flex-col gap-1 rounded-xl bg-card px-4.5 py-3.5">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                <span>{values.name}</span>
                {nameFromVies && <StatusBadge tone="neutral" label={t('counterparties.fromVies')} />}
              </p>
              <p className="font-mono text-sm text-muted-foreground">
                {values.vatNumber === ''
                  ? t('counterparties.eikLine', { eik: values.eik })
                  : t('counterparties.eikVatLine', { eik: values.eik, vatNumber: values.vatNumber })}
              </p>
            </div>
          ) : (
            <CounterpartyIdFields
              form={form}
              leading={<CounterpartyTextField form={form} field="name" hint={nameFromVies ? t('counterparties.fromVies') : undefined} />}
            />
          )}
          <CounterpartyAddressFields
            form={form}
            title={fromVies === null || fromVies.address === null ? t('counterparties.invoiceAddress') : t('counterparties.invoiceAddressFromVies')}
            compact
          />
          {values.type === 'non_eu_company' && <p className="text-sm text-muted-foreground">{t('counterparties.nonEuNoVies')}</p>}
          {!detailsOpen && <CounterpartyBlockSummary values={values} onChange={() => form.setDetailsOpen(true)} />}
        </>
      )}
    </>
  );
}

// On the page „Нов контрагент“ and on the card.
function FormFields({ companyId, form }: { readonly companyId: string; readonly form: CounterpartyFormState }) {
  const { values, detailsOpen, fromVies, vies, saved } = form;
  const isNew = saved === null;
  const nameFromVies = fromVies !== null && values.name === fromVies.name;
  const openDetails = () => form.setDetailsOpen(true);

  // A new one: first the ЕИК alone (INV-223 К3, К4); once VIES knows the company, its name and VAT number in a line,
  // the address in its fields and the rest collapsed.
  if (isNew && !detailsOpen) {
    return (
      <>
        <div className="md:max-w-sm">
          <CounterpartyTextField
            form={form}
            field="eik"
            hint={form.checking ? t('counterparties.checking') : vies === null ? t('counterparties.eikHint') : undefined}
            inputMode="numeric"
            placeholder={t('counterparties.eikPlaceholder')}
            className="font-mono tabular-nums"
            onValueChange={form.changeEik}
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
            <div className="flex flex-col gap-1 rounded-xl bg-muted px-4.5 py-3.5">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                <span>{values.name}</span>
                {nameFromVies && <StatusBadge tone="neutral" label={t('counterparties.fromVies')} />}
              </p>
              {values.vatNumber !== '' && <p className="font-mono text-sm text-muted-foreground">{t('counterparties.vatLine', { vatNumber: values.vatNumber })}</p>}
            </div>
            <CounterpartyAddressFields
              form={form}
              title={fromVies.address === null ? t('counterparties.invoiceAddress') : t('counterparties.invoiceAddressFromVies')}
              compact={false}
            />
            <CounterpartyDetailsSummary values={values} withType changeLabel={t('counterparties.changeDetails')} onChange={openDetails} />
          </>
        )}
      </>
    );
  }

  // Everything: a new one with its details open, and the card (INV-223 К11), which keeps the Latin name, the accounts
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
        <CounterpartyTextField form={form} field="name" hint={nameFromVies ? t('counterparties.fromVies') : undefined} />
        {detailsOpen && <CounterpartyTextField form={form} field="nameLatin" placeholder={t('counterparties.optional')} />}
      </div>
      <CounterpartyAddressFields form={form} title={t('counterparties.address')} compact={false} />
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
