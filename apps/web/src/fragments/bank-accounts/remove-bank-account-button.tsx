import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BankAccount } from '../../services/bank-accounts';
import { bankAccountKeys } from '../../services/bank-accounts';
import { shortIban } from '../../helpers/iban';
import { chartAccountKeys } from '../../services/chart-accounts';
import { ApiError } from '../../helpers/api-error';
import { useRemoveBankAccount } from '../../services/generated';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { Button } from '../../components/button';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

interface RemoveBankAccountButtonProps {
  readonly companyId: string;
  readonly account: BankAccount;
}

// „Махни“ on an account (INV-92 К10, К20, К21): the question with „Махни“ and „Отказ“, then DELETE. The api removes the
// sub-account with it and, for the default, makes the oldest of the others the default; the list and the chart are
// read again. A refusal keeps the dialog open and is a notification (ADR-001 §11).
export function RemoveBankAccountButton({ companyId, account }: RemoveBankAccountButtonProps) {
  const queryClient = useQueryClient();
  const mutation = useRemoveBankAccount();
  const [open, setOpen] = useState(false);
  const short = shortIban(account.iban);

  async function remove(): Promise<void> {
    try {
      await mutation.mutateAsync({ companyId, bankAccountId: account.id });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('bankAccountRemove.notRemoved'));
      throw error;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
      queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
    ]);
    toast(t('bankAccountRemove.removed', { shortIban: short }));
  }

  return (
    <>
      <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setOpen(true)}>
        {t('bankAccountRemove.remove')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('bankAccountRemove.question', { shortIban: short })}
        description={t('bankAccountRemove.consequence')}
        actionLabel={t('bankAccountRemove.remove')}
        cancelLabel={t('bankAccountRemove.cancel')}
        onConfirm={remove}
      />
    </>
  );
}
