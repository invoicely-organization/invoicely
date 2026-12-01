import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import {
  bankNameOfIban,
  type Currency,
  DEFAULT_BANK_ACCOUNT_CURRENCY,
  INVALID_IBAN_MESSAGE,
  isValidIban,
  normalizeIban,
  REQUIRED_FIELD_MESSAGE,
} from '@invoicely/shared';
import { bankAccountKeys, shortIban } from '../../entities/bank-account';
import { chartAccountKeys } from '../../entities/chart-account';
import { ApiError, useIntent } from '../../shared/api';
import { useCreateBankAccount } from '../../shared/api/generated';
import { applyApiErrors, CurrencySelect, FormErrorSummary, FormField } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { DialogFooter } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import { bankAccountEditTexts as t } from './texts';

interface Values {
  readonly iban: string;
  readonly bankName: string;
  readonly currency: Currency;
}

function bodyOf(v: Values) {
  return { iban: normalizeIban(v.iban), bankName: v.bankName.trim(), currency: v.currency };
}

function required(value: string): true | string {
  return value.trim() !== '' || REQUIRED_FIELD_MESSAGE;
}

// The rule of the contract (ibanInputSchema): empty is „Задължително поле“, a wrong IBAN „Невалиден IBAN“.
function validIban(value: string): true | string {
  const iban = normalizeIban(value);
  if (iban === '') return REQUIRED_FIELD_MESSAGE;
  return isValidIban(iban) || INVALID_IBAN_MESSAGE;
}

interface NewBankAccountFormProps {
  readonly companyId: string;
  readonly onDone: () => void;
}

// The form of „Нова банкова сметка“ (INV-92 К2, К3, К11, К13, К19, К21). The IBAN is checked by the rule of the
// contract while it is typed: once the field is left, a wrong one says „Невалиден IBAN“ under it, and „Запиши“ is not
// active while it is wrong (К2). A valid Bulgarian IBAN fills „Банка“ from the code of the bank (К3); a foreign one or
// an unknown code leaves it to the user and takes back what it filled (К11). The other errors come on „Запиши“, under
// their fields and in the summary at the top, and the dialog stays (ADR-001 §11; К19). One Idempotency-Key per intent
// (К13); after the save the dialog closes with a toast (К21).
export function NewBankAccountForm({ companyId, onDone }: NewBankAccountFormProps) {
  const queryClient = useQueryClient();
  const mutation = useCreateBankAccount();
  const form = useForm<Values>({ defaultValues: { iban: '', bankName: '', currency: DEFAULT_BANK_ACCOUNT_CURRENCY } });
  const { control, formState, handleSubmit, register, setValue, watch } = form;
  const values = watch();
  const intent = useIntent(bodyOf(values));
  const [ibanLeft, setIbanLeft] = useState(false);
  const filled = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  const iban = normalizeIban(values.iban);
  const ibanWrong = iban !== '' && !isValidIban(iban);

  function fillBank(text: string): void {
    const typed = normalizeIban(text);
    if (!isValidIban(typed)) return;
    const name = bankNameOfIban(typed);
    if (name !== null) {
      setValue('bankName', name, { shouldValidate: formState.isSubmitted });
      filled.current = name;
    } else if (filled.current !== null && values.bankName === filled.current) {
      setValue('bankName', '', { shouldValidate: false });
      filled.current = null;
    }
  }

  const save = handleSubmit(async (data) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const created = await mutation.mutateAsync({
        companyId,
        data: bodyOf(data),
        headers: { 'Idempotency-Key': intent.key },
      });
      intent.complete();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
        queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
      ]);
      toast(t.added(shortIban(created.iban)));
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.fields.length > 0) applyApiErrors(form, error.fields);
      else form.setError('root.save', { type: 'api', message: error instanceof ApiError ? error.message : t.notSaved });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  });

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void save(event)}>
      <FormErrorSummary errors={formState.errors} />
      <FormField
        name="iban"
        label={t.iban}
        error={ibanLeft && ibanWrong ? INVALID_IBAN_MESSAGE : formState.errors.iban?.message}
      >
        <Input
          type="text"
          autoComplete="off"
          spellCheck={false}
          className="font-mono tabular-nums"
          {...register('iban', {
            validate: validIban,
            onChange: (e: { target: { value: string } }) => fillBank(e.target.value),
            onBlur: () => setIbanLeft(true),
          })}
        />
      </FormField>
      <FormField name="bankName" label={t.bank} error={formState.errors.bankName?.message}>
        <Input
          type="text"
          {...register('bankName', {
            validate: required,
            onChange: () => {
              filled.current = null;
            },
          })}
        />
      </FormField>
      <Controller
        control={control}
        name="currency"
        render={({ field, fieldState }) => (
          <FormField name="currency" label={t.currency} error={fieldState.error?.message}>
            <CurrencySelect value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
          </FormField>
        )}
      />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {t.cancel}
        </Button>
        <Button type="submit" disabled={ibanWrong || pending} aria-busy={pending}>
          {t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
