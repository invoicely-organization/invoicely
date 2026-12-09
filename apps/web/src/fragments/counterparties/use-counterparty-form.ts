import { useEffect, useState } from 'react';
import type { FieldError } from '@invoicely/shared';
import type { CounterpartyType } from '../../services/counterparties';
import { fieldId } from '../../components/form-field';
import { isFormField, type CounterpartyTextField, type CounterpartyValues } from './counterparty-values';

export interface CounterpartyForm {
  readonly values: CounterpartyValues;
  /** The text under each wrong field, by the name of the field. */
  readonly errors: Readonly<Partial<Record<string, string>>>;
  /** What stopped the save and belongs to no field of the form; said over „Запиши“. */
  readonly formError: string | null;
  /** The collapsed part of the form („вид, име, латиница, сметки“ or „латиница, сметки, свързано лице“) is shown. */
  readonly detailsOpen: boolean;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly setText: (field: CounterpartyTextField, value: string) => void;
  readonly setType: (type: CounterpartyType) => void;
  readonly setIbans: (ibans: readonly string[]) => void;
  readonly setRelated: (related: boolean) => void;
  /** Other values, with no errors: the counterparty as the server answered it. */
  readonly reset: (values: CounterpartyValues) => void;
  /** Each error under its field and the focus on the first wrong one (ADR-001 §11); the details open when it is there. */
  readonly showErrors: (fields: readonly FieldError[]) => void;
  readonly showFormError: (message: string) => void;
  readonly clearErrors: () => void;
}

// The state of a form of a counterparty, shared by „Нов контрагент“ and the card (INV-223 К7): the values, the errors
// and whether the details are open. `inDetails` says which fields the collapsed part of that form hides.
export function useCounterpartyForm(initial: CounterpartyValues, inDetails: (field: string) => boolean): CounterpartyForm {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<CounterpartyForm['errors']>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [focusOn, setFocusOn] = useState<string | null>(null);

  // After the errors are drawn (and the details with them), so the field is on the page.
  useEffect(() => {
    if (focusOn === null) return;
    document.getElementById(fieldId(focusOn))?.focus();
    setFocusOn(null);
  }, [focusOn]);

  function clearErrors(): void {
    setErrors({});
    setFormError(null);
  }

  return {
    values,
    errors,
    formError,
    detailsOpen,
    setDetailsOpen,
    setText: (field, value) => {
      setValues((prev) => ({ ...prev, [field]: value }));
      setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([name]) => name !== field)));
    },
    setType: (type) => {
      // The country of the other type is not in the list of this one (the EU without Bulgaria, or the rest).
      setValues((prev) => ({ ...prev, type, country: '' }));
      clearErrors();
    },
    setIbans: (ibans) => setValues((prev) => ({ ...prev, ibans })),
    setRelated: (related) => setValues((prev) => ({ ...prev, related })),
    reset: (next) => {
      setValues(next);
      clearErrors();
    },
    showErrors: (fields) => {
      const ofFields = fields.filter((f) => isFormField(f.path));
      // The first text of a field stays: the contract may refuse one field twice.
      setErrors(Object.fromEntries([...ofFields].reverse().map((f) => [f.path, f.message])));
      // An error of a field that is not on the form is still said.
      setFormError(fields.find((f) => !isFormField(f.path))?.message ?? null);
      if (ofFields.some((f) => inDetails(f.path))) setDetailsOpen(true);
      setFocusOn(ofFields[0]?.path ?? null);
    },
    showFormError: (message) => setFormError(message),
    clearErrors,
  };
}
