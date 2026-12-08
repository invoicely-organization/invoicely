import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BankAccount } from '../../services/bank-accounts';
import { bankAccountKeys } from '../../services/bank-accounts';
import { shortIban } from '../../helpers/iban';
import { ApiError } from '../../helpers/api-error';
import { useUpdateBankAccount } from '../../services/generated';
import { Button } from '../../components/button';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

interface MakeDefaultButtonProps {
  readonly companyId: string;
  readonly account: BankAccount;
}

// „Направи по подразбиране“ on an account that is not the default (INV-92 К6, К20, К21): PATCH with isDefault and the
// version the row shows; the api takes the default from the other account in the same transaction. A refusal (a
// colleague changed the account) is a notification, and the list is read again (ADR-001 §11).
export function MakeDefaultButton({ companyId, account }: MakeDefaultButtonProps) {
  const queryClient = useQueryClient();
  const mutation = useUpdateBankAccount();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  async function makeDefault(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await mutation.mutateAsync({ companyId, bankAccountId: account.id, data: { isDefault: true, version: account.version } });
      toast(t('bankAccountDefault.done', { shortIban: shortIban(account.iban) }));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('bankAccountDefault.notDone'));
    } finally {
      await queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) });
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Button type="button" variant="link" size="sm" className="px-0" aria-busy={pending} onClick={() => void makeDefault()}>
      {t('bankAccountDefault.makeDefault')}
    </Button>
  );
}
