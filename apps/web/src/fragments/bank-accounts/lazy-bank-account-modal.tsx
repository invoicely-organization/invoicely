import { lazyModal } from '../../components/lazy-modal';
import { t } from '../../i18n/t';
import type { BankAccountModalProps } from './bank-account-modal';

// The modal of a bank account with its form, asked at the first opening (ADR-001 §15).
export const LazyBankAccountModal = lazyModal<BankAccountModalProps>(
  () => import('./bank-account-modal').then((m) => m.BankAccountModal),
  () => t('bankAccountEdit.notOpened'),
);
