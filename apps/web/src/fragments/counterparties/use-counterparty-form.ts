import { useEffect, useState } from 'react';
import type { FieldError } from '@invoicely/shared';
import type { CounterpartyType } from '../../services/counterparties';
import { fieldId } from '../../components/form-field';
import type { CounterpartyTextField, CounterpartyValues } from './counterparty-values';

export type CounterpartyErrors = Readonly<Partial<Record<string, string>>>;

export interface CounterpartyForm {
  readonly values: CounterpartyValues;
  readonly errors: CounterpartyErrors;
  /** The collapsed part of the form („вид, име, латиница, сметки“ or „латиница, сметки, свързано лице“) is shown. */
  readonly detailsOpen: boolean;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly setText: (field: CounterpartyTextField, value: string) => void;
  readonly setType: (type: CounterpartyType) => void;
  readonly setIbans: (ibans: readonly string[]) => void;
  readonly setRelated: (related: boolean) => void;
  readonly reset: (values: CounterpartyValues) => void;
  /** Each error under its field and the focus on the first wrong one (ADR-001 §11); the details open when it is there. */
  readonly showErrors: (fields: readonly FieldError[], inDetails: (path: string) => boolean) => void;
  readonly clearErrors: () => void;
}

// The state of a form of a counterparty, shared by „Нов контрагент“ and the card (INV-223 К7): the values, the errors
// by field and whether the details are open.
export function useCounterpartyForm(initial: CounterpartyValues, initiallyOpen = false): CounterpartyForm {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<CounterpartyErrors>({});
  const [detailsOpen, setDetailsOpen] = useState(initiallyOpen);
  const [focusOn, setFocusOn] = useState<string | null>(null);

  // After the errors are drawn (and the details with them), so the field is on the page.
  useEffect(() => {
    if (focusOn === null) return;
    document.getElementById(fieldId(focusOn))?.focus();
    setFocusOn(null);
  }, [focusOn]);

  function without(path: string): void {
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== path)));
  }

  return {
    values,
    errors,
    detailsOpen,
    setDetailsOpen,
    setText: (field, value) => {
      setValues((prev) => ({ ...prev, [field]: value }));
      without(field);
    },
    setType: (type) => {
      // The country of the other type is not in the list of this one (the EU without Bulgaria, or the rest).
      setValues((prev) => ({ ...prev, type, country: '' }));
      setErrors({});
    },
    setIbans: (ibans) => setValues((prev) => ({ ...prev, ibans })),
    setRelated: (related) => setValues((prev) => ({ ...prev, related })),
    reset: (next) => {
      setValues(next);
      setErrors({});
    },
    showErrors: (fields, inDetails) => {
      // The first text of a field stays: the contract may refuse one field twice.
      setErrors(Object.fromEntries([...fields].reverse().map((f) => [f.path, f.message])));
      if (fields.some((f) => inDetails(f.path))) setDetailsOpen(true);
      setFocusOn(fields[0]?.path ?? null);
    },
    clearErrors: () => setErrors({}),
  };
}
