import { useEffect, useState, type ReactNode } from 'react';
import { toast } from './toast';

interface ModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

// A modal with a form is a file of its own, asked at the first opening (ADR-001 §15: "Модал с форма се тегли при
// отваряне, не с екрана"). Until it is opened once nothing of it is on the page; once its file has come, the next
// modal of the page shows it without a wait. A file that does not come (no network, or a deploy that removed the old
// files) closes the modal and says `notOpened`; the next opening asks for it again.
export function lazyModal<P extends ModalProps>(load: () => Promise<(props: P) => ReactNode>, notOpened: () => string): (props: P) => ReactNode {
  type Modal = (props: P) => ReactNode;
  let loaded: Modal | undefined;

  return function LazyModal(props: P) {
    const { open, onOpenChange } = props;
    const [Modal, setModal] = useState<Modal | undefined>(() => loaded);
    useEffect(() => {
      if (!open || Modal !== undefined) return;
      let live = true;
      load().then(
        (modal) => {
          loaded = modal;
          if (live) setModal(() => modal);
        },
        () => {
          if (!live) return;
          toast.error(notOpened());
          onOpenChange(false);
        },
      );
      return () => {
        live = false;
      };
    }, [open, Modal, onOpenChange]);
    if (Modal === undefined) return null;
    return <Modal {...props} />;
  };
}
