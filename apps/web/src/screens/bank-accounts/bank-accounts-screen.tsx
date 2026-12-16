import { PageHeader } from '../../components/page-header';
import { BankAccountsSection } from '../../fragments/bank-accounts/bank-accounts-section';
import { companyLine } from '../../fragments/company/company-line';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { useCompany } from '../../services/companies';
import { t } from '../../i18n/t';

// "/c/$companyId/bank-accounts": „Банкови сметки“ of a company, a section of its own in the sidebar: the title, the
// company and its ЕИК under it, and the accounts that go into its invoices. Without an access only
// „Нямаш достъп до тази фирма“, as on the other screens of a company.
export function BankAccountsScreen({ companyId }: { readonly companyId: string }) {
  const company = useCompany(companyId);
  if (isNoAccess(company.error)) return <CompanyNoAccess />;
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title={t('companySections.bankAccounts')} description={companyLine(company.data)} />
      <BankAccountsSection companyId={companyId} />
    </section>
  );
}
