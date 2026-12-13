import { useRef, useState } from 'react';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
import {
  bankAccountSchema,
  bankNameOfIban,
  createBankAccountSchema,
  DEFAULT_BANK_ACCOUNT_CURRENCY,
  ibanInputSchema,
  INVALID_IBAN_MESSAGE,
  normalizeIban,
  type NewBankAccount,
} from '@invoicely/shared';
import type { BankAccount } from '../../services/bank-accounts';
import { bankAccountKeys } from '../../services/bank-accounts';
import { chartAccountKeys } from '../../services/chart-accounts';
import { createBankAccount, updateBankAccount } from '../../services/generated';
import { useIntent } from '../../services/use-intent';
import { applyApiErrors } from '../../components/apply-api-errors';
import { CurrencySelect } from '../../components/currency-select';
import { DialogActions } from '../../components/dialog-actions';
import { FormErrorSummary } from '../../components/form-error-summary';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/modal';
import { toast } from '../../components/toast';
import { VersionConflictDialog } from '../../components/version-conflict-dialog';
import { versionConflictOf } from '../../components/version-conflict';
import { ApiError } from '../../helpers/api-error';
import { formatTimeSofia } from '../../helpers/date';
import { groupedIban, shortIban } from '../../helpers/iban';
import { t } from '../../i18n/t';

export interface BankAccountModalProps {
  readonly companyId: string;
  /** The account to change; without it the modal adds a new one. */
  readonly account?: BankAccount | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// The modal of a bank account (INV-92 К19, К20), in the frame of components/modal: „Нова банкова сметка“, or „Банкова
// сметка“ where only „Банка“ changes (К9). „Отказ“, Esc and the cross close it without a save; the form is made anew at
// every opening. Its file is asked at the first opening, not with the screen (ADR-001 §15; the lazy modal is in
// bank-accounts-section.tsx).
export function BankAccountModal({ companyId, account, open, onOpenChange }: BankAccountModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t(account === undefined ? 'bankAccountEdit.newTitle' : 'bankAccountEdit.editTitle')}</DialogTitle>
        </DialogHeader>
        <BankAccountForm companyId={companyId} account={account} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

// A change checks only „Банка“: the IBAN and the currency are read only (К9), so the IBAN saved is not checked again.
const changeBankAccountSchema = createBankAccountSchema.extend({ iban: z.string() });

// The account in details.current of a 409 VERSION_CONFLICT, read by the schema of the contract.
function theirsOf(error: unknown): BankAccount | null {
  const conflict = versionConflictOf(error);
  if (conflict === null) return null;
  const parsed = bankAccountSchema.safeParse(conflict.current);
  return parsed.success ? parsed.data : null;
}

interface BankAccountFormProps {
  readonly companyId: string;
  /** The account to change; without it the form adds a new one. */
  readonly account?: BankAccount | undefined;
  readonly onDone: () => void;
}

// The one form of a bank account, new or changed (INV-92 К2, К3, К9, К11, К13, К14, К19 to К21), checked by the schema
// of the contract, the same as the api's.
// A new one: the IBAN is checked while it is typed; once the field is left, a wrong one says „Невалиден IBAN“ under it,
// and „Запиши“ is not active while it is wrong (К2). A valid Bulgarian IBAN fills „Банка“ from the code of the bank
// (К3); a foreign one or an unknown code leaves it to the user and takes back what it filled (К11). One
// Idempotency-Key per intent (К13).
// A change: the IBAN and the currency read only and out of the order of Tab, so the form opens on „Банка“. The save
// sends the name with the version the user opened (ADR-002 §8). A colleague's change meanwhile gives 409 and the window
// of ADR-001 §11: who changed the account and when, and the choice; nothing is written over his change without it (К14).
// The other errors come on „Запиши“, under their fields and in the summary at the top, and the dialog stays (ADR-001
// §11; К19). After the save the dialog closes with a toast (К21).
function BankAccountForm({ companyId, account, onDone }: BankAccountFormProps) {
  const queryClient = useQueryClient();
  const isNew = account === undefined;
  const form = useForm({
    resolver: isNew ? zodResolver(createBankAccountSchema) : zodResolver(changeBankAccountSchema),
    defaultValues: {
      iban: account?.iban ?? '',
      bankName: account?.bankName ?? '',
      currency: account?.currency ?? DEFAULT_BANK_ACCOUNT_CURRENCY,
    },
  });
  const { control, formState, handleSubmit, register, setValue, getValues, watch } = form;
  const values = watch();
  const intent = useIntent(values);
  // The account a change is written over: the one opened, or the colleague's after a 409.
  const [base, setBase] = useState(account);
  const [conflict, setConflict] = useState<BankAccount | null>(null);
  const [ibanLeft, setIbanLeft] = useState(false);
  const filled = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  const ibanWrong = isNew && normalizeIban(values.iban) !== '' && !ibanInputSchema.safeParse(values.iban).success;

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

  async function refresh(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
      queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
    ]);
  }

  async function send(write: () => Promise<string>): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const done = await write();
      setConflict(null);
      await refresh();
      toast(done);
      onDone();
    } catch (error) {
      const theirs = theirsOf(error);
      if (theirs !== null) setConflict(theirs);
      else if (error instanceof ApiError && error.fields.length > 0) applyApiErrors(form, error.fields);
      else form.setError('root.save', { type: 'api', message: error instanceof ApiError ? error.message : t('bankAccountEdit.notSaved') });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function create(data: NewBankAccount): Promise<string> {
    const created = await createBankAccount(companyId, data, { 'Idempotency-Key': intent.key });
    intent.complete();
    return t('bankAccountEdit.added', { shortIban: shortIban(created.iban) });
  }

  async function change(from: BankAccount, bankName: string): Promise<string> {
    await updateBankAccount(companyId, from.id, { bankName, version: from.version });
    return t('bankAccountEdit.saved');
  }

  const save = handleSubmit(async (data) => {
    if (base === undefined) return send(() => create(data));
    if (data.bankName === base.bankName) return onDone();
    return send(() => change(base, data.bankName));
  });

  // "Запиши моите промени върху новата версия": my name on the version of the colleague.
  function keepMine(): void {
    if (conflict === null) return;
    setBase(conflict);
    void send(() => change(conflict, getValues('bankName').trim()));
  }

  // "Отхвърли моите промени": the account as the colleague left it.
  function dropMine(): void {
    if (conflict === null) return;
    setBase(conflict);
    setValue('bankName', conflict.bankName);
    setConflict(null);
    void queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) });
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void save(event)}>
      <FormErrorSummary errors={formState.errors} />
      {base === undefined ? (
        <FormField name="iban" label={t('bankAccountEdit.iban')} error={ibanLeft && ibanWrong ? INVALID_IBAN_MESSAGE : formState.errors.iban?.message}>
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
      ) : (
        <FormField name="iban" label={t('bankAccountEdit.iban')}>
          <Input type="text" readOnly tabIndex={-1} value={groupedIban(base.iban)} className="bg-muted font-mono tabular-nums" />
        </FormField>
      )}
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
      {base === undefined ? (
        <Controller
          control={control}
          name="currency"
          render={({ field, fieldState }) => (
            <FormField name="currency" label={t('bankAccountEdit.currency')} error={fieldState.error?.message}>
              <CurrencySelect value={field.value ?? DEFAULT_BANK_ACCOUNT_CURRENCY} onChange={field.onChange} onBlur={field.onBlur} />
            </FormField>
          )}
        />
      ) : (
        <FormField name="currency" label={t('bankAccountEdit.currency')}>
          <Input type="text" readOnly tabIndex={-1} value={base.currency} className="bg-muted" />
        </FormField>
      )}
      <DialogActions
        actionLabel={t('bankAccountEdit.save')}
        cancelLabel={t('bankAccountEdit.cancel')}
        pending={pending}
        disabled={ibanWrong}
        onCancel={onDone}
      />
      <VersionConflictDialog
        open={conflict !== null}
        title={t('bankAccountEdit.conflictTitle')}
        description={conflict === null ? '' : t('bankAccountEdit.conflict', { who: conflict.updatedBy.fullName, time: formatTimeSofia(conflict.updatedAt) })}
        pending={pending}
        onKeepMine={keepMine}
        onDropMine={dropMine}
      >
        {conflict !== null && base !== undefined && conflict.bankName !== base.bankName && (
          <p className="text-sm">{t('bankAccountEdit.conflictField', { label: t('bankAccountEdit.bank'), theirs: conflict.bankName, mine: getValues('bankName') })}</p>
        )}
      </VersionConflictDialog>
    </form>
  );
}
