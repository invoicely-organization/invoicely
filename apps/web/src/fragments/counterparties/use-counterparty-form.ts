import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  COUNTERPARTY_MESSAGES,
  EIK_FORMAT,
  REQUIRED_FIELD_MESSAGE,
  counterpartyExistsDetailsSchema,
  counterpartyVersionConflictDetailsSchema,
  isValidEik,
  type FieldError,
} from '@invoicely/shared';
import { fieldId } from '../../components/form-field';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { addressPartsOf, findEik, viesCompanyOf, type AddressParts, type EikFound } from '../../services/companies';
import { counterpartyKeys, type Counterparty, type CounterpartyType } from '../../services/counterparties';
import { checkCounterpartyVies, createCounterparty, getCounterparty, updateCounterparty } from '../../services/generated';
import { useIntent } from '../../services/use-intent';
import {
  changesOf,
  emptyValues,
  fieldErrorsOfValues,
  isFormField,
  isUntouched,
  newCounterpartyOf,
  valuesOf,
  withMyChanges,
  type CounterpartyTextField,
  type CounterpartyValues,
} from './counterparty-values';

const ADDRESS_FIELDS: readonly (keyof AddressParts)[] = ['street', 'streetNumber', 'city', 'postalCode'];
// What a new counterparty shows while its details are collapsed: the ЕИК and the address (INV-223 К4).
const SHOWN_COLLAPSED: readonly string[] = ['eik', ...ADDRESS_FIELDS];
// What the block of an invoice shows in place of the line of VIES once „Промени“ opens it (INV-226).
const ID_FIELDS: readonly string[] = ['name', 'eik', 'vatNumber', 'country', 'registrationNumber'];
// The address an invoice is printed with (INV-226 К8): the contract keeps it optional, an invoice needs it.
const INVOICE_ADDRESS: readonly ('street' | 'city')[] = ['street', 'city'];
const DIGITS = /^\d+$/;

/** What VIES gave for the ЕИК in the field: the name, the VAT number and the address it filled (INV-227 К13). */
export interface FromVies {
  readonly name: string;
  readonly vatNumber: string;
  readonly address: AddressParts | null;
}

/** A colleague changed the counterparty while it was open here: who and when (ADR-002 §8). */
export interface ChangedMeanwhile {
  readonly who: string;
  readonly at: string;
}

export interface CounterpartyFormState {
  readonly values: CounterpartyValues;
  /** The text under each wrong field, by the name of the field. */
  readonly errors: Readonly<Partial<Record<string, string>>>;
  /** What stopped the save and belongs to no field of the form. */
  readonly formError: string | null;
  /** The collapsed part of the form is shown. */
  readonly detailsOpen: boolean;
  /** The block of an invoice opened from an empty „Контрагент“ asks for the type and the ЕИК alone (INV-227 К5). */
  readonly eikAlone: boolean;
  /** The counterparty as the server keeps it, on its card; null for a new one. */
  readonly saved: Counterparty | null;
  /** The ЕИК is asked from VIES now. */
  readonly checking: boolean;
  /** What VIES said for the ЕИК in the field; null before an answer and for a counterparty that is not a Bulgarian company. */
  readonly vies: EikFound['vies'] | null;
  /** VIES knows the company of the ЕИК; null otherwise. */
  readonly fromVies: FromVies | null;
  /** The name in the field is the one VIES gave (it says „от VIES“). */
  readonly nameFromVies: boolean;
  /** The counterparty with the same ЕИК or VAT number already in „Контрагенти“ (409 COUNTERPARTY_EXISTS). */
  readonly existingId: string | null;
  readonly changedMeanwhile: ChangedMeanwhile | null;
  /** Something typed is not saved. */
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly setDetailsOpen: (open: boolean) => void;
  readonly setText: (field: CounterpartyTextField, value: string) => void;
  readonly setIbans: (ibans: readonly string[]) => void;
  readonly setRelated: (related: boolean) => void;
  /** The ЕИК typed: a new counterparty asks VIES for it as soon as it is whole. */
  readonly changeEik: (eik: string) => void;
  readonly chooseType: (type: CounterpartyType) => void;
  /** A new one from what was typed in „Контрагент“ of an invoice (INV-226 К2): digits are the ЕИК, anything else the name. */
  readonly start: (typed: string) => void;
  /** A new one from the company VIES gave in the list of „Контрагент“, filled, without asking VIES again (INV-228 К5). */
  readonly startFromVies: (found: EikFound) => void;
  /** Empty again, nothing kept („Откажи“ of the block of an invoice, INV-226 К7). */
  readonly clear: () => void;
  /** What stops the counterparty from being written, under its fields; true when nothing does. */
  readonly check: () => boolean;
  /** Writes a new one (POST, one Idempotency-Key per intent) or the changes of the card (PATCH with the version that was
   * opened); null when nothing was written: refused (said in the form) or nothing changed. */
  readonly save: () => Promise<Counterparty | null>;
  /** The counterparty that already exists (409 COUNTERPARTY_EXISTS), read; null when it cannot be read (said in the form). */
  readonly existing: () => Promise<Counterparty | null>;
  /** The counterparty as the server answered it (the check in VIES of the card), kept here and in the cache. */
  readonly keepSaved: (next: Counterparty) => void;
}

interface CounterpartyFormOptions {
  /** The card: the counterparty to change. Without it the form is of a new one. */
  readonly counterparty?: Counterparty | undefined;
  /** In „Нова фактура“: the address the invoice is printed with is required too (INV-226 К8). */
  readonly forInvoice?: boolean;
}

// The one state of the form of a counterparty (INV-223, INV-226, INV-227, INV-228), for „Нов контрагент“, its card and
// the block „Нов контрагент“ of „Нова фактура“: the values, the errors under the fields, the lookup of a new ЕИК in VIES
// (no button: a whole ЕИК with the right check digit is asked at once, GET /registry/eik/{eik}, at most 5 s) with the
// name, the VAT number and the address it fills, and the write: POST for a new one, PATCH of only the changed fields for
// the card, where a change of a colleague meanwhile keeps what I typed on top of the new version.
export function useCounterpartyForm(companyId: string, { counterparty, forInvoice = false }: CounterpartyFormOptions = {}): CounterpartyFormState {
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState<Counterparty | null>(counterparty ?? null);
  const [values, setValues] = useState<CounterpartyValues>(counterparty === undefined ? emptyValues('bg_company') : valuesOf(counterparty));
  const [errors, setErrors] = useState<CounterpartyFormState['errors']>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [onlyEik, setOnlyEik] = useState(false);
  const [focusOn, setFocusOn] = useState<string | null>(null);
  const [found, setFound] = useState<EikFound | null>(null);
  const [checking, setChecking] = useState(false);
  const [existingId, setExistingId] = useState<string | null>(null);
  const [changedMeanwhile, setChangedMeanwhile] = useState<ChangedMeanwhile | null>(null);
  const [saving, setSaving] = useState(false);
  const askedEik = useRef('');
  const inFlight = useRef(false);
  const intent = useIntent(newCounterpartyOf(values));

  // Only a Bulgarian company is looked up by ЕИК.
  const lookedUp = values.type === 'bg_company' ? found : null;
  const company = lookedUp === null ? null : viesCompanyOf(lookedUp);
  const fromVies =
    company === null
      ? null
      : { name: company.name, vatNumber: lookedUp?.vatNumber ?? '', address: company.address === null ? null : addressPartsOf(company.address) };

  // After the errors are drawn (and the details with them), so the field is on the page.
  useEffect(() => {
    if (focusOn === null) return;
    document.getElementById(fieldId(focusOn))?.focus();
    setFocusOn(null);
  }, [focusOn]);

  function setText(field: CounterpartyTextField, value: string): void {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([name]) => name !== field)));
  }

  function clearErrors(): void {
    setErrors({});
    setFormError(null);
  }

  function reset(next: CounterpartyValues): void {
    setValues(next);
    clearErrors();
  }

  // An error of a field the collapsed form hides opens the details: on the card the Latin name, in the block of an invoice
  // the fields the line of VIES stands for, on the page everything but the ЕИК and the address.
  function inDetails(field: string): boolean {
    if (saved !== null) return field === 'nameLatin';
    return forInvoice ? ID_FIELDS.includes(field) : !SHOWN_COLLAPSED.includes(field);
  }

  // Each error under its field and the focus on the first wrong one (ADR-001 §11); an error of no field over „Запиши“.
  function showErrors(fields: readonly FieldError[]): void {
    const ofFields = fields.filter((f) => isFormField(f.path));
    // The first text of a field stays: the contract may refuse one field twice.
    setErrors(Object.fromEntries([...ofFields].reverse().map((f) => [f.path, f.message])));
    setFormError(fields.find((f) => !isFormField(f.path))?.message ?? null);
    if (ofFields.some((f) => inDetails(f.path))) setDetailsOpen(true);
    setFocusOn(ofFields[0]?.path ?? null);
  }

  // A save the api refused: each error under its field; one without a field, or no answer at all, over „Запиши“.
  function showSaveError(error: unknown): void {
    if (error instanceof ApiError && error.fields.length > 0) showErrors(error.fields);
    else setFormError(error instanceof ApiError ? error.message : t('counterparties.saveFailed'));
  }

  function lookup(text: string): void {
    const eik = text.trim();
    askedEik.current = eik;
    setFound(null);
    setChecking(false);
    if (!EIK_FORMAT.test(eik)) return;
    if (!isValidEik(eik)) return showErrors([{ path: 'eik', code: 'INVALID_EIK', message: COUNTERPARTY_MESSAGES.invalidEik }]);
    setChecking(true);
    void findEik(eik).then((answer) => {
      // A late answer for an ЕИК that is no longer in the field is dropped.
      if (askedEik.current !== eik) return;
      setChecking(false);
      if (answer === null) return showErrors([{ path: 'eik', code: 'INVALID_EIK', message: COUNTERPARTY_MESSAGES.invalidEik }]);
      accept(answer);
    });
  }

  // What VIES answered for the ЕИК: its name, VAT number and address go into the fields (each may be changed after);
  // without data in VIES everything is typed by hand, the name first (INV-223 К5, INV-226 К4). On the page the details
  // open for it; the block of an invoice shows its fields with the type still collapsed (INV-227 К5, К13).
  function accept(answer: EikFound): void {
    askedEik.current = answer.eik;
    setChecking(false);
    setFound(answer);
    const known = viesCompanyOf(answer);
    if (forInvoice) {
      setOnlyEik(false);
      setDetailsOpen(false);
    }
    if (known === null) {
      if (!forInvoice) setDetailsOpen(true);
      // After the fields are drawn; on the page a field still being typed in keeps the focus.
      requestAnimationFrame(() => {
        if (forInvoice || document.activeElement === null || document.activeElement === document.body) document.getElementById(fieldId('name'))?.focus();
      });
      return;
    }
    setText('name', known.name);
    setText('vatNumber', answer.vatNumber ?? '');
    const address = known.address === null ? null : addressPartsOf(known.address);
    if (address !== null) for (const field of ADDRESS_FIELDS) setText(field, address[field]);
  }

  function changeEik(value: string): void {
    if (saved !== null) return setText('eik', value);
    // The name, the number and the address VIES gave belong to the ЕИК that was in the field; what was changed by hand stays.
    if (fromVies !== null) {
      if (values.name === fromVies.name) setText('name', '');
      if (values.vatNumber === fromVies.vatNumber) setText('vatNumber', '');
      for (const field of ADDRESS_FIELDS) if (fromVies.address !== null && values[field] === fromVies.address[field]) setText(field, '');
    }
    setText('eik', value);
    setExistingId(null);
    lookup(value);
  }

  function chooseType(type: CounterpartyType): void {
    // The country of the other type is not in the list of this one (the EU without Bulgaria, or the rest).
    setValues((prev) => ({ ...prev, type, country: '' }));
    clearErrors();
    setExistingId(null);
  }

  function start(typed: string): void {
    const text = typed.trim();
    const digits = DIGITS.test(text);
    reset({ ...emptyValues('bg_company'), ...(digits ? { eik: text } : { name: text }) });
    // Typed as a name, the type is asked first (INV-226 К5); an ЕИК is a Bulgarian company until „Промени“. From an empty
    // field the type and the ЕИК alone (INV-227 К5).
    setDetailsOpen(!digits);
    setOnlyEik(text === '');
    setExistingId(null);
    lookup(digits ? text : '');
  }

  function startFromVies(answer: EikFound): void {
    reset({ ...emptyValues('bg_company'), eik: answer.eik });
    setDetailsOpen(false);
    setOnlyEik(false);
    setExistingId(null);
    accept(answer);
  }

  function clear(): void {
    lookup('');
    reset(emptyValues('bg_company'));
    setDetailsOpen(false);
    setOnlyEik(false);
    setExistingId(null);
  }

  function check(): boolean {
    const missing: FieldError[] = forInvoice
      ? INVOICE_ADDRESS.filter((field) => values[field].trim() === '').map((field) => ({ path: field, code: 'REQUIRED', message: REQUIRED_FIELD_MESSAGE }))
      : [];
    const wrong = [...fieldErrorsOfValues(values), ...missing];
    if (wrong.length > 0) showErrors(wrong);
    return wrong.length === 0;
  }

  function keepSaved(next: Counterparty): void {
    setSaved(next);
    queryClient.setQueryData(counterpartyKeys.one(companyId, next.id), next);
  }

  async function create(): Promise<Counterparty | null> {
    try {
      const created = await createCounterparty(companyId, newCounterpartyOf(values), { 'Idempotency-Key': intent.key });
      intent.complete();
      queryClient.setQueryData(counterpartyKeys.one(companyId, created.id), created);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      // INV-226 К5: the VAT number of a company of the EU written with an invoice is checked in VIES once it is written;
      // the answer is kept as evidence on its card (INV-143). A VIES that does not answer stops nothing here.
      if (forInvoice && created.type === 'eu_company' && created.vatNumber !== null) {
        void checkCounterpartyVies(companyId, created.id, { 'Idempotency-Key': crypto.randomUUID() }).catch(() => undefined);
      }
      return created;
    } catch (error) {
      const exists = error instanceof ApiError && error.code === 'COUNTERPARTY_EXISTS' ? counterpartyExistsDetailsSchema.safeParse(error.details) : null;
      if (exists?.success === true) setExistingId(exists.data.existingId);
      else showSaveError(error);
      return null;
    }
  }

  async function update(base: Counterparty): Promise<Counterparty | null> {
    try {
      const next = await updateCounterparty(companyId, base.id, { ...changesOf(base, values), version: base.version });
      keepSaved(next);
      reset(valuesOf(next));
      setChangedMeanwhile(null);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      return next;
    } catch (error) {
      const conflict =
        error instanceof ApiError && error.code === 'VERSION_CONFLICT' ? counterpartyVersionConflictDetailsSchema.safeParse(error.details) : null;
      if (conflict?.success !== true) {
        showSaveError(error);
        return null;
      }
      // The form goes on from the new version with what I typed kept; the next „Запиши“ writes it.
      const { current, changedBy, changedAt } = conflict.data;
      reset(withMyChanges(base, values, current));
      keepSaved(current);
      setChangedMeanwhile({ who: changedBy.name, at: changedAt });
      return null;
    }
  }

  async function save(): Promise<Counterparty | null> {
    if (inFlight.current) return null;
    if (saved !== null && Object.keys(changesOf(saved, values)).length === 0) {
      setChangedMeanwhile(null);
      return null;
    }
    if (!check()) return null;
    inFlight.current = true;
    setSaving(true);
    clearErrors();
    setExistingId(null);
    try {
      return await (saved === null ? create() : update(saved));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function existing(): Promise<Counterparty | null> {
    if (existingId === null) return null;
    try {
      return await getCounterparty(companyId, existingId);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : t('form.actionFailed'));
      return null;
    }
  }

  return {
    values,
    errors,
    formError,
    detailsOpen,
    eikAlone: onlyEik && values.type === 'bg_company',
    saved,
    checking,
    vies: lookedUp?.vies ?? null,
    fromVies,
    nameFromVies: fromVies !== null && values.name === fromVies.name,
    existingId,
    changedMeanwhile,
    dirty: saved === null ? !isUntouched(values) : Object.keys(changesOf(saved, values)).length > 0,
    saving,
    setDetailsOpen,
    setText,
    setIbans: (ibans) => setValues((prev) => ({ ...prev, ibans })),
    setRelated: (related) => setValues((prev) => ({ ...prev, related })),
    changeEik,
    chooseType,
    start,
    startFromVies,
    clear,
    check,
    save,
    existing,
    keepSaved,
  };
}
