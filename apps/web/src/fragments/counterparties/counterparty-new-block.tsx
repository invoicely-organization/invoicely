import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { CircleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { fieldId } from '../../components/form-field';
import { StatusBadge } from '../../components/status-badge';
import { t } from '../../i18n/t';
import { CounterpartyAddressFields, CounterpartyIdFields, CounterpartyTextField } from './counterparty-fields';
import type { PickedCounterparty } from './counterparty-picker';
import { CounterpartyTypeChips } from './counterparty-type-chips';
import type { NewCounterparty } from './use-new-counterparty';

interface CounterpartyNewBlockProps {
  readonly block: NewCounterparty;
  /** „Откажи“ or Esc (К7): the form closes the block and empties „Контрагент“. */
  readonly onCancel: () => void;
  /** „Избери го“ of „Контрагентът вече съществува.“ (К8): the form takes the counterparty that exists. */
  readonly onChooseExisting: (counterparty: PickedCounterparty) => void;
}

// „Нов контрагент“ inside the form of a document (INV-226 К2–К8, INV-227 К5 and К13; the approved sketches 2, 2б, 2в):
// a block in the place of „Контрагент“, never a window or another page. Opened from an empty field it asks for the type
// and the ЕИК alone. An ЕИК found in VIES shows the company with „от VIES“ and its address in the fields, the type
// collapsed in one line; without data in VIES the fields are typed by hand; a name typed in „Контрагент“ asks for the
// type first. „Откажи“ or Esc close it and keep nothing.
export function CounterpartyNewBlock({ block, onCancel, onChooseExisting }: CounterpartyNewBlockProps) {
  const { form, existingId, askingEik } = block;
  const { values, detailsOpen } = form;
  const headingId = useId();
  const box = useRef<HTMLElement>(null);
  const existingBox = useRef<HTMLDivElement>(null);

  // The block takes the focus when it opens, so the keyboard goes on inside it (К21); asking for the ЕИК alone, the
  // cursor is in „ЕИК“ (INV-227 К5).
  const opensAskingEik = useRef(askingEik);
  useEffect(() => {
    const eik = opensAskingEik.current ? document.getElementById(fieldId('eik')) : null;
    (eik ?? box.current)?.focus();
  }, []);

  useEffect(() => {
    if (existingId !== null) existingBox.current?.focus();
  }, [existingId]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    // An open list inside the block closes first; Esc on the block closes the block (К21).
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (event.target instanceof HTMLElement && event.target.getAttribute('aria-expanded') === 'true') return;
    event.preventDefault();
    onCancel();
  }

  async function chooseExisting(): Promise<void> {
    const existing = await block.existing();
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

      {existingId !== null && (
        <Alert ref={existingBox} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p>{t('counterparties.exists')}</p>
            <Button type="button" variant="link" size="inline" onClick={() => void chooseExisting()}>
              {t('counterparties.chooseExisting')}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {detailsOpen && <CounterpartyTypeChips value={values.type} onChoose={block.chooseType} hideLabel />}

      {askingEik ? (
        <div className="md:max-w-sm">
          <CounterpartyTextField
            form={form}
            field="eik"
            hint={block.checking ? t('counterparties.checking') : t('counterparties.eikHintWithAddress')}
            inputMode="numeric"
            className="font-mono tabular-nums"
            onValueChange={block.changeEik}
          />
        </div>
      ) : (
        <CounterpartyDetails block={block} />
      )}

      {form.formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {form.formError}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{t('counterparties.savedWithInvoice')}</p>
    </section>
  );
}

// The counterparty once the block knows how to ask for it: what VIES found (the company and its address in the fields,
// INV-227 К13) or the fields to type by hand, and the type collapsed in one line.
function CounterpartyDetails({ block }: { readonly block: NewCounterparty }) {
  const { form, fromVies, viesStatus } = block;
  const { values, detailsOpen } = form;
  const nameFromVies = fromVies !== null && values.name === fromVies.name;
  const nameField = <CounterpartyTextField form={form} field="name" hint={nameFromVies ? t('counterparties.fromVies') : undefined} />;
  return (
    <>
      {block.checking && <p className="text-sm text-muted-foreground">{t('counterparties.checking')}</p>}
      {viesStatus !== null && <p>{t(viesStatus === 'not_found' ? 'counterparties.viesNoData' : 'counterparties.viesDown')}</p>}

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
        <CounterpartyIdFields form={form} onEikChange={block.changeEik} leading={nameField} />
      )}

      <CounterpartyAddressFields
        form={form}
        title={fromVies === null ? t('counterparties.invoiceAddress') : t('counterparties.invoiceAddressFromVies')}
        quietTitle
      />

      {values.type === 'non_eu_company' && <p className="text-sm text-muted-foreground">{t('counterparties.nonEuNoVies')}</p>}

      {!detailsOpen && (
        <DetailsSummary
          label={t('counterparties.details')}
          parts={[
            <SummaryValue key="type" label={t('counterparties.summary.type')} value={t(`counterparties.typeInLine.${values.type}`)} />,
            t('counterparties.summary.noIbans'),
          ]}
          changeLabel={t('counterparties.changeNew')}
          onChange={() => form.setDetailsOpen(true)}
          inline
        />
      )}
    </>
  );
}
