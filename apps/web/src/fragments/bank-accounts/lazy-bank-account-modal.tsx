import { useEffect, useState } from 'react';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';
import type { BankAccountModalProps } from './bank-account-modal';

type Modal = (props: BankAccountModalProps) => React.ReactNode;

// The file of the modal, once it has come: the next modal of the page shows it without a wait.
let loaded: Modal | undefined;

// The modal with its form is a file of its own, asked at the first opening (ADR-001 §15: "Модал с форма се тегли при
// отваряне, не с екрана"). Until it is opened once nothing of it is on the page. A file that does not come (no network,
// or a deploy that removed the old files) closes the modal and says so; the next opening asks for it again.
export function LazyBankAccountModal(props: BankAccountModalProps) {
  const { open, onOpenChange } = props;
  const [Modal, setModal] = useState<Modal | undefined>(() => loaded);
  useEffect(() => {
    if (!open || Modal !== undefined) return;
    let live = true;
    import('./bank-account-modal').then(
      (m) => {
        loaded = m.BankAccountModal;
        if (live) setModal(() => m.BankAccountModal);
      },
      () => {
        if (!live) return;
        toast.error(t('bankAccountEdit.notOpened'));
        onOpenChange(false);
      },
    );
    return () => {
      live = false;
    };
  }, [open, Modal, onOpenChange]);
  if (Modal === undefined) return null;
  return <Modal {...props} />;
}
