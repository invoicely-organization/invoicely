import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon } from 'lucide-react';
import { counterpartyVersionConflictDetailsSchema, type FieldError } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { FormField } from '../../components/form-field';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { formatTimeSofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import { counterpartyKeys, type Counterparty } from '../../services/counterparties';
import { updateCounterparty } from '../../services/generated';
import { CounterpartyDetailsSummary } from './counterparty-details-summary';
import { CounterpartyAddressFields, CounterpartyIdFields, CounterpartyTextField, RelatedPartyCheckbox } from './counterparty-fields';
import { CounterpartyIbans } from './counterparty-ibans';
import { CounterpartyTypeSelect } from './counterparty-type-select';
import { changesOf, fieldErrorsOfValues, isFormField, valuesOf, withMyChanges } from './counterparty-values';
import { CounterpartyViesCheck } from './counterparty-vies-check';
import { useCounterpartyForm } from './use-counterparty-form';

// The field of the collapsed part of the card that can carry an error; one there opens the details.
const IN_DETAILS: readonly string[] = ['nameLatin'];

/** A colleague changed the counterparty while it was open here: who and when (ADR-002 §8). */
interface ChangedMeanwhile {
  readonly who: string;
  readonly at: string;
}

interface CounterpartyEditFormProps {
  readonly companyId: string;
  /** The counterparty as the cache holds it: the save and the check in VIES write their answers there. */
  readonly counterparty: Counterparty;
}

// The card of a counterparty (INV-223 К11, К12; the sketch of the card): the name, the type, the numbers and the
// address, with the Latin name, the accounts and „Свързано лице“ collapsed in one line. „Запиши“ sends only the changed
// fields with the version that was opened (ADR-002 §8). A change of a colleague meanwhile is said in a line over
// „Запиши“, not in a dialog: the form goes on from the new version with what I typed kept, and the next „Запиши“
// writes it.
export function CounterpartyEditForm({ companyId, counterparty }: CounterpartyEditFormProps) {
  const queryClient = useQueryClient();
  const [base, setBase] = useState(counterparty);
  const form = useCounterpartyForm(valuesOf(counterparty));
  const { values, detailsOpen } = form;
  const [changedMeanwhile, setChangedMeanwhile] = useState<ChangedMeanwhile | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function showErrors(fields: readonly FieldError[]): void {
    form.showErrors(
      fields.filter((f) => isFormField(f.path)),
      (path) => IN_DETAILS.includes(path),
    );
    setFormError(fields.find((f) => !isFormField(f.path))?.message ?? null);
  }

  function keep(next: Counterparty): void {
    setBase(next);
    queryClient.setQueryData(counterpartyKeys.one(companyId, next.id), next);
  }

  async function save(): Promise<void> {
    if (inFlight.current) return;
    const changed = changesOf(base, values);
    if (Object.keys(changed).length === 0) return setChangedMeanwhile(null);
    const wrong = fieldErrorsOfValues(values);
    if (wrong.length > 0) return showErrors(wrong);
    inFlight.current = true;
    setPending(true);
    setFormError(null);
    form.clearErrors();
    try {
      const next = await updateCounterparty(companyId, base.id, { ...changed, version: base.version });
      keep(next);
      form.reset(valuesOf(next));
      setChangedMeanwhile(null);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      toast(t('counterparties.saved'));
    } catch (error) {
      const conflict =
        error instanceof ApiError && error.code === 'VERSION_CONFLICT' ? counterpartyVersionConflictDetailsSchema.safeParse(error.details) : null;
      if (conflict?.success === true) {
        const { current, changedBy, changedAt } = conflict.data;
        form.reset(withMyChanges(base, values, current));
        keep(current);
        setChangedMeanwhile({ who: changedBy.name, at: changedAt });
      } else if (error instanceof ApiError && error.fields.length > 0) {
        showErrors(error.fields);
      } else {
        setFormError(error instanceof ApiError ? error.message : t('counterparties.saveFailed'));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save();
  }

  // The check is of the number the server keeps: a number changed in the field is saved first.
  const canCheckVies = base.vatNumber !== null && values.type === base.type && values.vatNumber.trim() === base.vatNumber;

  return (
    <form className="flex flex-col gap-5" noValidate onSubmit={onSubmit}>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <CounterpartyTextField form={form} field="name" />
        <FormField name="type" label={t('counterparties.type')}>
          <CounterpartyTypeSelect value={values.type} onChange={form.setType} />
        </FormField>
      </div>
      <CounterpartyIdFields
        form={form}
        vatNumberFooter={canCheckVies ? <CounterpartyViesCheck companyId={companyId} counterparty={counterparty} /> : undefined}
      />
      <CounterpartyAddressFields form={form} title={t('counterparties.address')} />
      {detailsOpen ? (
        <>
          <div className="md:max-w-sm">
            <CounterpartyTextField form={form} field="nameLatin" placeholder={t('counterparties.optional')} />
          </div>
          <CounterpartyIbans form={form} />
          <RelatedPartyCheckbox form={form} />
          <div>
            <Button type="button" variant="link" size="inline" onClick={() => form.setDetailsOpen(false)}>
              {t('counterparties.hideDetails')}
            </Button>
          </div>
        </>
      ) : (
        <CounterpartyDetailsSummary
          values={values}
          withType={false}
          changeLabel={t('counterparties.changeCardDetails')}
          onChange={() => form.setDetailsOpen(true)}
        />
      )}

      {changedMeanwhile !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{t('counterparties.changedMeanwhile', { who: changedMeanwhile.who, time: formatTimeSofia(changedMeanwhile.at) })}</p>
          </AlertDescription>
        </Alert>
      )}
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex justify-end border-t pt-5">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('counterparties.save')}
        </Button>
      </div>
    </form>
  );
}
