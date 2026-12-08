import { BankAccountRow } from './bank-account-row';
import { useBankAccounts } from '../../services/bank-accounts';
import { MakeDefaultButton } from './make-default-button';
import { AddBankAccountButton } from './add-bank-account-button';
import { EditBankAccountButton } from './edit-bank-account-button';
import { RemoveBankAccountButton } from './remove-bank-account-button';
import { Section, type SectionState } from '../../components/section';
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
  // A refresh in the background that fails keeps the list already shown (ADR-001 §13): the error is for a first load.
  const state: SectionState =
    accounts.data === undefined
      ? accounts.isError
        ? { kind: 'error', text: t('companyCard.bankAccountsLoadError'), onRetry: () => void accounts.refetch() }
        : { kind: 'loading' }
      : accounts.data.items.length === 0
        ? { kind: 'empty', text: t('companyCard.noBankAccounts') }
        : { kind: 'data' };

  return (
    <Section id={BANK_ACCOUNTS_ANCHOR} title={t('companyCard.bankAccounts')} state={state} action={<AddBankAccountButton companyId={companyId} />}>
      <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
        {accounts.data?.items.map((account) => (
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
    </Section>
  );
}
