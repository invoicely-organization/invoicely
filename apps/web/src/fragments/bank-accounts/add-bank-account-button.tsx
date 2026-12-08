import { useState } from 'react';
import { Button } from '../../components/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/modal';
import { NewBankAccountForm } from './new-bank-account-form';
import { t } from '../../i18n/t';

interface AddBankAccountButtonProps {
  readonly companyId: string;
}

// „Добави сметка“ (INV-92 К18): white with an outline, next to the title of the section; it opens the dialog „Нова
// банкова сметка“ (К19). „Отказ“, Esc and the cross close it without a save; the form is made anew at every opening.
export function AddBankAccountButton({ companyId }: AddBankAccountButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        {t('bankAccountEdit.add')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t('bankAccountEdit.newTitle')}</DialogTitle>
          </DialogHeader>
          <NewBankAccountForm companyId={companyId} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
