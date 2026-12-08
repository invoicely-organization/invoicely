import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { bankAccountSchema, updateBankAccountSchema } from '@invoicely/shared';
import type { BankAccount } from '../../services/bank-accounts';
import { bankAccountKeys } from '../../services/bank-accounts';
import { groupedIban } from '../../helpers/iban';
import { chartAccountKeys } from '../../services/chart-accounts';
import { ApiError } from '../../helpers/api-error';
import { useUpdateBankAccount } from '../../services/generated';
import { applyApiErrors } from '../../components/apply-api-errors';
import { DialogActions } from '../../components/dialog-actions';
import { FormErrorSummary } from '../../components/form-error-summary';
import { FormField } from '../../components/form-field';
import { VersionConflictDialog } from '../../components/version-conflict-dialog';
import { versionConflictOf } from '../../components/version-conflict';
import { formatTimeSofia } from '../../helpers/date';
import { Input } from '../../components/input';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

// The one field of the dialog, by the rule of the contract for the bank of a PATCH (required here, up to 200 characters).
const bankNameFormSchema = updateBankAccountSchema.pick({ bankName: true }).required();

// The account in details.current of a 409 VERSION_CONFLICT, read by the schema of the contract.
function theirsOf(error: unknown): BankAccount | null {
  const conflict = versionConflictOf(error);
  if (conflict === null) return null;
  const parsed = bankAccountSchema.safeParse(conflict.current);
  return parsed.success ? parsed.data : null;
}

interface BankAccountEditFormProps {
  readonly companyId: string;
  readonly account: BankAccount;
  readonly onDone: () => void;
}

// The form of „Банкова сметка“ (INV-92 К9, К14, К20, К21): the IBAN and the currency read only and out of the order of
// Tab, so the dialog opens on „Банка“, the one field that changes.
// The save sends the name with the version the user opened (ADR-002 §8). A colleague's change meanwhile gives 409 and
// the window of ADR-001 §11: who changed the account and when, and the choice; nothing is written over his change
// without it (К14). After the save the dialog closes with „Промените са записани.“ (К21).
export function BankAccountEditForm({ companyId, account, onDone }: BankAccountEditFormProps) {
  const queryClient = useQueryClient();
  const mutation = useUpdateBankAccount();
  const form = useForm({ resolver: zodResolver(bankNameFormSchema), defaultValues: { bankName: account.bankName } });
  const { formState, handleSubmit, register, setValue, getValues } = form;
  const [base, setBase] = useState<BankAccount>(account);
  const [conflict, setConflict] = useState<BankAccount | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  async function send(from: BankAccount, bankName: string): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await mutation.mutateAsync({ companyId, bankAccountId: from.id, data: { bankName, version: from.version } });
      setConflict(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
        queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
      ]);
      toast(t('bankAccountEdit.saved'));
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

  const save = handleSubmit(async ({ bankName }) => {
    if (bankName === base.bankName) return onDone();
    await send(base, bankName);
  });

  // "Запиши моите промени върху новата версия": my name on the version of the colleague.
  function keepMine(): void {
    if (conflict === null) return;
    setBase(conflict);
    void send(conflict, getValues('bankName').trim());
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
      <FormField name="iban" label={t('bankAccountEdit.iban')}>
        <Input type="text" readOnly tabIndex={-1} value={groupedIban(base.iban)} className="bg-muted font-mono tabular-nums" />
      </FormField>
      <FormField name="bankName" label={t('bankAccountEdit.bank')} error={formState.errors.bankName?.message}>
        <Input type="text" {...register('bankName')} />
      </FormField>
      <FormField name="currency" label={t('bankAccountEdit.currency')}>
        <Input type="text" readOnly tabIndex={-1} value={base.currency} className="bg-muted" />
      </FormField>
      <DialogActions
        actionLabel={t('bankAccountEdit.save')}
        cancelLabel={t('bankAccountEdit.cancel')}
        pending={pending}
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
        {conflict !== null && conflict.bankName !== base.bankName && (
          <p className="text-sm">{t('bankAccountEdit.conflictField', { label: t('bankAccountEdit.bank'), theirs: conflict.bankName, mine: getValues('bankName') })}</p>
        )}
      </VersionConflictDialog>
    </form>
  );
}
