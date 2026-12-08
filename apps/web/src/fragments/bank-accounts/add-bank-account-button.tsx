import { useState } from 'react';
import { Button } from '../../components/button';
import { LazyBankAccountModal } from './lazy-bank-account-modal';
import { t } from '../../i18n/t';

interface AddBankAccountButtonProps {
  readonly companyId: string;
}

// „Добави сметка“ (INV-92 К18): white with an outline, next to the title of the section; it opens the modal „Нова
// банкова сметка“ (К19, bank-account-modal.tsx).
export function AddBankAccountButton({ companyId }: AddBankAccountButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        {t('bankAccountEdit.add')}
      </Button>
      <LazyBankAccountModal companyId={companyId} open={open} onOpenChange={setOpen} />
    </>
  );
}
