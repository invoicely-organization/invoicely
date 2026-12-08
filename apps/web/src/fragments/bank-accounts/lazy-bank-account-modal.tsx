import { lazy, Suspense, useState } from 'react';
import type { BankAccountModalProps } from './bank-account-modal';

const BankAccountModal = lazy(() => import('./bank-account-modal').then((m) => ({ default: m.BankAccountModal })));

// The modal with its form is a file of its own, asked at the first opening (ADR-001 §15: "Модал с форма се тегли при
// отваряне, не с екрана"). Until it is opened once nothing of it is on the page.
export function LazyBankAccountModal(props: BankAccountModalProps) {
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  if (!opened) return null;
  return (
    <Suspense fallback={null}>
      <BankAccountModal {...props} />
    </Suspense>
  );
}
