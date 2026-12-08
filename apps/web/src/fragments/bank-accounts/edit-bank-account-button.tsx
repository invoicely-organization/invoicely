import { useState } from 'react';
import type { BankAccount } from '../../services/bank-accounts';
import { Button } from '../../components/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/modal';
import { BankAccountEditForm } from './bank-account-edit-form';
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
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t('bankAccountEdit.editTitle')}</DialogTitle>
          </DialogHeader>
          <BankAccountEditForm companyId={companyId} account={account} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
