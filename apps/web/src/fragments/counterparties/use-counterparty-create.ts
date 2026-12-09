import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { COUNTERPARTY_MESSAGES, counterpartyExistsDetailsSchema } from '@invoicely/shared';
import { ApiError } from '../../helpers/api-error';
import { viesCompanyOf, type EikFound } from '../../services/companies';
import { counterpartyKeys, type Counterparty, type CounterpartyType } from '../../services/counterparties';
import { createCounterparty } from '../../services/generated';
import { useIntent } from '../../services/use-intent';
import { showSaveError } from './counterparty-form-footer';
import { newCounterpartyOf } from './counterparty-values';
import type { CounterpartyForm } from './use-counterparty-form';
import { useEikLookup } from './use-eik-lookup';
import { addressPartsOf, type AddressParts } from './vies-address';

/** What VIES gave for the ЕИК in the field: the name, the VAT number and the address it filled (INV-227 К13). */
export interface FromVies {
  readonly name: string;
  readonly vatNumber: string;
  readonly address: AddressParts | null;
}

const ADDRESS_FIELDS: readonly (keyof AddressParts)[] = ['street', 'streetNumber', 'city', 'postalCode'];

export interface CounterpartyCreate {
  /** The ЕИК is asked from VIES now. */
  readonly checking: boolean;
  /** What VIES said for the ЕИК in the field; null before an answer and for a counterparty that is not a Bulgarian company. */
  readonly vies: EikFound['vies'] | null;
  /** VIES knows the company of the ЕИК; null otherwise. */
  readonly fromVies: FromVies | null;
  /** The counterparty with the same ЕИК or VAT number already in „Контрагенти“ (409 COUNTERPARTY_EXISTS). */
  readonly existingId: string | null;
  /** Asks VIES for an ЕИК; an empty one forgets the last answer. */
  readonly lookup: (eik: string) => void;
  /** What VIES already answered for the ЕИК in the field, put in as if it had been asked now (INV-228 К5). */
  readonly accept: (found: EikFound) => void;
  readonly changeEik: (eik: string) => void;
  readonly chooseType: (type: CounterpartyType) => void;
  readonly forgetExisting: () => void;
  /** The POST of INV-143, one Idempotency-Key per intent; null when the api refused it (said in the form). */
  readonly write: () => Promise<Counterparty | null>;
}

// A new counterparty, on its page („Нов контрагент“, INV-223) and in the block of a document (INV-226): the ЕИК asked in
// VIES, the name, the VAT number and the address filled from it (the address in its fields, INV-227 К13; each field
// may be changed), and the write into „Контрагенти“ with what the api refused. What VIES changes besides (which fields
// open, where the focus goes) is `afterVies`, the caller's.
export function useCounterpartyCreate(companyId: string, form: CounterpartyForm, afterVies: (found: EikFound) => void): CounterpartyCreate {
  const queryClient = useQueryClient();
  const { values } = form;
  const eik = useEikLookup(
    () => form.showErrors([{ path: 'eik', code: 'INVALID_EIK', message: COUNTERPARTY_MESSAGES.invalidEik }]),
    fillFromVies,
  );
  const intent = useIntent(newCounterpartyOf(values));
  const [existingId, setExistingId] = useState<string | null>(null);

  // Only a Bulgarian company is looked up by ЕИК.
  const lookedUp = values.type === 'bg_company' ? eik.found : null;
  const vies = lookedUp?.vies ?? null;
  const company = lookedUp === null ? null : viesCompanyOf(lookedUp);
  const fromVies =
    company === null
      ? null
      : { name: company.name, vatNumber: lookedUp?.vatNumber ?? '', address: company.address === null ? null : addressPartsOf(company.address) };

  function fillFromVies(answer: EikFound): void {
    const known = viesCompanyOf(answer);
    if (known !== null) {
      form.setText('name', known.name);
      form.setText('vatNumber', answer.vatNumber ?? '');
      const address = known.address === null ? null : addressPartsOf(known.address);
      if (address !== null) for (const field of ADDRESS_FIELDS) form.setText(field, address[field]);
    }
    afterVies(answer);
  }

  function changeEik(value: string): void {
    // The name, the number and the address VIES gave belong to the ЕИК that was in the field; what was changed by hand stays.
    if (fromVies !== null) {
      if (values.name === fromVies.name) form.setText('name', '');
      if (values.vatNumber === fromVies.vatNumber) form.setText('vatNumber', '');
      for (const field of ADDRESS_FIELDS) if (fromVies.address !== null && values[field] === fromVies.address[field]) form.setText(field, '');
    }
    form.setText('eik', value);
    setExistingId(null);
    eik.lookup(value);
  }

  async function write(): Promise<Counterparty | null> {
    setExistingId(null);
    form.clearErrors();
    try {
      const created = await createCounterparty(companyId, newCounterpartyOf(values), { 'Idempotency-Key': intent.key });
      intent.complete();
      queryClient.setQueryData(counterpartyKeys.one(companyId, created.id), created);
      void queryClient.invalidateQueries({ queryKey: counterpartyKeys.lists(companyId) });
      return created;
    } catch (error) {
      const existing = error instanceof ApiError && error.code === 'COUNTERPARTY_EXISTS' ? counterpartyExistsDetailsSchema.safeParse(error.details) : null;
      if (existing?.success === true) setExistingId(existing.data.existingId);
      else showSaveError(form, error);
      return null;
    }
  }

  return {
    checking: eik.pending,
    vies,
    fromVies,
    existingId,
    lookup: eik.lookup,
    accept: eik.accept,
    changeEik,
    chooseType: (type) => {
      form.setType(type);
      setExistingId(null);
    },
    forgetExisting: () => setExistingId(null),
    write,
  };
}
