import type { BankAccount } from '../../services/bank-accounts';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/modal';
import { BankAccountEditForm } from './bank-account-edit-form';
import { NewBankAccountForm } from './new-bank-account-form';
import { t } from '../../i18n/t';

export interface BankAccountModalProps {
  readonly companyId: string;
  /** The account to change; without it the modal adds a new one. */
  readonly account?: BankAccount;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// The modal of a bank account (INV-92 К19, К20), in the frame of components/modal: „Нова банкова сметка“ with the whole
// form, or „Банкова сметка“ where only „Банка“ changes (К9). „Отказ“, Esc and the cross close it without a save; the
// form is made anew at every opening. Its file is asked at the first opening, not with the screen (ADR-001 §15).
export function BankAccountModal({ companyId, account, open, onOpenChange }: BankAccountModalProps) {
  const done = () => onOpenChange(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t(account === undefined ? 'bankAccountEdit.newTitle' : 'bankAccountEdit.editTitle')}</DialogTitle>
        </DialogHeader>
        {account === undefined ? (
          <NewBankAccountForm companyId={companyId} onDone={done} />
        ) : (
          <BankAccountEditForm companyId={companyId} account={account} onDone={done} />
        )}
      </DialogContent>
    </Dialog>
  );
}
