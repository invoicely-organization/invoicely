import { useState } from 'react';
import type { BankAccount } from '../../services/bank-accounts';
import { Button } from '../../components/button';
import { LazyBankAccountModal } from './lazy-bank-account-modal';
import { t } from '../../i18n/t';

interface EditBankAccountButtonProps {
  readonly companyId: string;
  readonly account: BankAccount;
}

// „Промени“ on the row of an account (INV-92 К20): the same dialog as „Добави сметка“, with the title „Банкова сметка“,
// where only „Банка“ changes (К9).
export function EditBankAccountButton({ companyId, account }: EditBankAccountButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setOpen(true)}>
        {t('bankAccountEdit.edit')}
      </Button>
      <LazyBankAccountModal companyId={companyId} account={account} open={open} onOpenChange={setOpen} />
    </>
  );
}
