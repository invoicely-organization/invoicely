import { useRef, useState } from 'react';
import { REQUIRED_FIELD_MESSAGE, type FieldError } from '@invoicely/shared';
import { fieldId } from '../../components/form-field';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import type { EikFound } from '../../services/companies';
import type { CounterpartyType } from '../../services/counterparties';
import { checkCounterpartyVies, getCounterparty } from '../../services/generated';
import { pickedOf, type PickedCounterparty } from './counterparty-picker';
import { emptyValues, fieldErrorsOfValues, type CounterpartyValues } from './counterparty-values';
import { useCounterpartyCreate, type FromVies } from './use-counterparty-create';
import { useCounterpartyForm, type CounterpartyForm } from './use-counterparty-form';

// What the counterparty is shown by while „Промени“ is closed: the name and the numbers of VIES, or the fields.
const ID_FIELDS: readonly string[] = ['name', 'eik', 'vatNumber', 'country', 'registrationNumber'];
// The address the invoice is printed with (INV-226 К8): the contract keeps it optional, an invoice needs it.
const INVOICE_ADDRESS: readonly ('street' | 'city')[] = ['street', 'city'];
const DIGITS = /^\d+$/;

export interface NewCounterparty {
  /** The block „Нов контрагент“ is in the form. */
  readonly isOpen: boolean;
  readonly form: CounterpartyForm;
  /** The ЕИК is asked from VIES now. */
  readonly checking: boolean;
  /** VIES knows the company of the ЕИК (К3); null before an answer, for another type, and when VIES has nothing. */
  readonly fromVies: FromVies | null;
  /** What VIES answered when it had no data or did not answer (К3, К4). */
  readonly viesStatus: 'not_found' | 'unavailable' | null;
  /** The counterparty with the same ЕИК or VAT number already in „Контрагенти“ (К8). */
  readonly existingId: string | null;
  /** Opened from an empty „Контрагент“, the block asks only for the type and the ЕИК until VIES answers (INV-227 К5). */
  readonly askingEik: boolean;
  /** The block opens with what was typed in „Контрагент“ (К2): digits are the ЕИК, anything else the name. */
  readonly start: (typed: string) => void;
  /** The block opens with the company VIES gave in the list of „Контрагент“, filled, without asking VIES again (INV-228 К5). */
  readonly startFromVies: (found: EikFound) => void;
  /** „Откажи“ (К7): nothing is kept. */
  readonly close: () => void;
  readonly chooseType: (type: CounterpartyType) => void;
  readonly changeEik: (eik: string) => void;
  /** What stops the counterparty from being written, under its fields (К8); true when nothing does. */
  readonly check: () => boolean;
  /** Writes it into „Контрагенти“ (К7), one Idempotency-Key per intent; null when the api refused it (said in the block). */
  readonly save: () => Promise<PickedCounterparty | null>;
  /** „Избери го“ (К8): the counterparty that already exists, as the invoice takes it. */
  readonly existing: () => Promise<PickedCounterparty | null>;
}

// The empty address fields an invoice needs, as errors of their fields.
function missingAddress(values: CounterpartyValues): FieldError[] {
  return INVOICE_ADDRESS.filter((field) => values[field].trim() === '').map((field) => ({ path: field, code: 'REQUIRED', message: REQUIRED_FIELD_MESSAGE }));
}

// „Нов контрагент“ inside „Нова фактура“ (INV-226 К2–К8, INV-227 К5): the state of the block, and the lookup in VIES and
// the write of „Нов контрагент“ of INV-223 (`useCounterpartyCreate`, which also puts the address VIES gave into its
// fields), when the invoice is issued or saved. Its fields are those of INV-223; only the invoice address is also
// required here.
export function useNewCounterparty(companyId: string): NewCounterparty {
  const [isOpen, setOpen] = useState(false);
  const [onlyEik, setOnlyEik] = useState(false);
  const form = useCounterpartyForm(emptyValues('bg_company'), (field) => ID_FIELDS.includes(field));
  const { values } = form;
  const create = useCounterpartyCreate(companyId, form, afterVies);
  const { vies, fromVies, existingId } = create;
  const inFlight = useRef(false);
  const viesStatus = vies === null || vies.status === 'found' ? null : vies.status;

  function focusName(): void {
    // After the block draws the field.
    requestAnimationFrame(() => document.getElementById(fieldId('name'))?.focus());
  }

  // Once VIES answered, the block shows the company it found, its address in the fields and the type collapsed in a line
  // (INV-227 К5, К13); without data in VIES the fields are typed by hand, the name first (INV-226 К4).
  function afterVies(found: EikFound): void {
    setOnlyEik(false);
    form.setDetailsOpen(false);
    if (found.vies.status !== 'found' || found.vies.name === null) focusName();
  }

  function start(typed: string): void {
    const text = typed.trim();
    const digits = DIGITS.test(text);
    form.reset({ ...emptyValues('bg_company'), ...(digits ? { eik: text } : { name: text }) });
    // Typed as a name, the block asks for the type first (К5); an ЕИК is a Bulgarian company until „Промени“. From an
    // empty field it asks for the type and the ЕИК alone (INV-227 К5).
    form.setDetailsOpen(!digits);
    setOnlyEik(text === '');
    create.forgetExisting();
    setOpen(true);
    create.lookup(digits ? text : '');
  }

  function startFromVies(found: EikFound): void {
    form.reset({ ...emptyValues('bg_company'), eik: found.eik });
    setOnlyEik(false);
    create.forgetExisting();
    setOpen(true);
    create.accept(found);
  }

  function close(): void {
    create.lookup('');
    form.reset(emptyValues('bg_company'));
    form.setDetailsOpen(false);
    create.forgetExisting();
    setOnlyEik(false);
    setOpen(false);
  }

  function check(): boolean {
    const wrong = [...fieldErrorsOfValues(values), ...missingAddress(values)];
    if (wrong.length > 0) form.showErrors(wrong);
    return wrong.length === 0;
  }

  async function save(): Promise<PickedCounterparty | null> {
    if (inFlight.current || !check()) return null;
    inFlight.current = true;
    try {
      const created = await create.write();
      if (created === null) return null;
      // К5: the VAT number of a company of the EU is checked in VIES once it is written; the answer is kept as evidence
      // on its card (INV-143). Whether it may be issued to is checked before „Издай“ in INV-173, so a VIES that does
      // not answer stops nothing here.
      if (created.type === 'eu_company' && created.vatNumber !== null) {
        void checkCounterpartyVies(companyId, created.id, { 'Idempotency-Key': crypto.randomUUID() }).catch(() => undefined);
      }
      return pickedOf(created);
    } finally {
      inFlight.current = false;
    }
  }

  async function existing(): Promise<PickedCounterparty | null> {
    if (existingId === null) return null;
    try {
      return pickedOf(await getCounterparty(companyId, existingId));
    } catch (error) {
      form.showFormError(error instanceof ApiError ? error.message : t('form.actionFailed'));
      return null;
    }
  }

  return {
    isOpen,
    form,
    checking: create.checking,
    fromVies,
    viesStatus,
    existingId,
    askingEik: onlyEik && values.type === 'bg_company',
    start,
    startFromVies,
    close,
    chooseType: create.chooseType,
    changeEik: create.changeEik,
    check,
    save,
    existing,
  };
}
