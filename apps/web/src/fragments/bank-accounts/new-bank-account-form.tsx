import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import {
  bankNameOfIban,
  createBankAccountSchema,
  DEFAULT_BANK_ACCOUNT_CURRENCY,
  ibanInputSchema,
  INVALID_IBAN_MESSAGE,
  normalizeIban,
} from '@invoicely/shared';
import { bankAccountKeys } from '../../services/bank-accounts';
import { shortIban } from '../../helpers/iban';
import { chartAccountKeys } from '../../services/chart-accounts';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { useCreateBankAccount } from '../../services/generated';
import { applyApiErrors } from '../../components/apply-api-errors';
import { CurrencySelect } from '../../components/currency-select';
import { DialogActions } from '../../components/dialog-actions';
import { FormErrorSummary } from '../../components/form-error-summary';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

interface NewBankAccountFormProps {
  readonly companyId: string;
  readonly onDone: () => void;
}

// The form of „Нова банкова сметка“ (INV-92 К2, К3, К11, К13, К19, К21), checked by the schema of the contract
// (createBankAccountSchema), the same as the api's. The IBAN is checked while it is typed: once the field is left, a
// wrong one says „Невалиден IBAN“ under it, and „Запиши“ is not active while it is wrong (К2). A valid Bulgarian IBAN
// fills „Банка“ from the code of the bank (К3); a foreign one or an unknown code leaves it to the user and takes back
// what it filled (К11). The other errors come on „Запиши“, under their fields and in the summary at the top, and the
// dialog stays (ADR-001 §11; К19). One Idempotency-Key per intent (К13); after the save the dialog closes with a toast
// (К21).
export function NewBankAccountForm({ companyId, onDone }: NewBankAccountFormProps) {
  const queryClient = useQueryClient();
  const mutation = useCreateBankAccount();
  const form = useForm({
    resolver: zodResolver(createBankAccountSchema),
    defaultValues: { iban: '', bankName: '', currency: DEFAULT_BANK_ACCOUNT_CURRENCY },
  });
  const { control, formState, handleSubmit, register, setValue, watch } = form;
  const values = watch();
  const intent = useIntent(values);
  const [ibanLeft, setIbanLeft] = useState(false);
  const filled = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  const ibanWrong = normalizeIban(values.iban) !== '' && !ibanInputSchema.safeParse(values.iban).success;

  function fillBank(text: string): void {
    const parsed = ibanInputSchema.safeParse(text);
    if (!parsed.success) return;
    const name = bankNameOfIban(parsed.data);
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
      const created = await mutation.mutateAsync({ companyId, data, headers: { 'Idempotency-Key': intent.key } });
      intent.complete();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
        queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
      ]);
      toast(t('bankAccountEdit.added', { shortIban: shortIban(created.iban) }));
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.fields.length > 0) applyApiErrors(form, error.fields);
      else form.setError('root.save', { type: 'api', message: error instanceof ApiError ? error.message : t('bankAccountEdit.notSaved') });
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
        label={t('bankAccountEdit.iban')}
        error={ibanLeft && ibanWrong ? INVALID_IBAN_MESSAGE : formState.errors.iban?.message}
      >
        <Input
          type="text"
          autoComplete="off"
          spellCheck={false}
          className="font-mono tabular-nums"
          {...register('iban', {
            onChange: (e: { target: { value: string } }) => fillBank(e.target.value),
            onBlur: () => setIbanLeft(true),
          })}
        />
      </FormField>
      <FormField name="bankName" label={t('bankAccountEdit.bank')} error={formState.errors.bankName?.message}>
        <Input
          type="text"
          {...register('bankName', {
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
          <FormField name="currency" label={t('bankAccountEdit.currency')} error={fieldState.error?.message}>
            <CurrencySelect
              value={field.value ?? DEFAULT_BANK_ACCOUNT_CURRENCY}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          </FormField>
        )}
      />
      <DialogActions
        actionLabel={t('bankAccountEdit.save')}
        cancelLabel={t('bankAccountEdit.cancel')}
        pending={pending}
        disabled={ibanWrong}
        onCancel={onDone}
      />
    </form>
  );
}
