import { useId } from 'react';
import { BankAccountRow } from './bank-account-row';
import { useBankAccounts } from '../../services/bank-accounts';
import { MakeDefaultButton } from './make-default-button';
import { AddBankAccountButton } from './add-bank-account-button';
import { EditBankAccountButton } from './edit-bank-account-button';
import { RemoveBankAccountButton } from './remove-bank-account-button';
import { PageState } from '../../components/page-state';
import { t } from '../../i18n/t';

// The anchor of the section: the row „Банкови сметки“ of „Още“ (INV-109) leads to /c/{companyId}#bank-accounts; the
// section has no address of its own (INV-92 К18).
export const BANK_ACCOUNTS_ANCHOR = 'bank-accounts';

interface BankAccountsSectionProps {
  readonly companyId: string;
}

// „Банкови сметки“ on the card of a company (INV-92 К1, К18, К20): the title with „Добави сметка“ on its right, then
// every account, the oldest first, with „Промени“, „Направи по подразбиране“ (not on the default) and „Махни“; the four
// states of ADR-001 §13. The list is white rows on the grey canvas, as the lists of „Екип“.
export function BankAccountsSection({ companyId }: BankAccountsSectionProps) {
  const accounts = useBankAccounts(companyId);
  const headingId = useId();

  let body;
  if (accounts.isError) {
    body = <PageState kind="error" title={t('companyCard.bankAccountsLoadError')} onRetry={() => void accounts.refetch()} />;
  } else if (accounts.data === undefined) {
    body = <PageState kind="loading" />;
  } else if (accounts.data.items.length === 0) {
    body = <PageState kind="empty" title={t('companyCard.noBankAccounts')} />;
  } else {
    body = (
      <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
        {accounts.data.items.map((account) => (
          <BankAccountRow
            key={account.id}
            account={account}
            actions={
              <>
                <EditBankAccountButton companyId={companyId} account={account} />
                {!account.isDefault && <MakeDefaultButton companyId={companyId} account={account} />}
                <RemoveBankAccountButton companyId={companyId} account={account} />
              </>
            }
          />
        ))}
      </ul>
    );
  }

  return (
    <section id={BANK_ACCOUNTS_ANCHOR} aria-labelledby={headingId} className="flex scroll-mt-6 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-display text-xl font-bold leading-tight">
          {t('companyCard.bankAccounts')}
        </h2>
        <AddBankAccountButton companyId={companyId} />
      </div>
      {body}
    </section>
  );
}
