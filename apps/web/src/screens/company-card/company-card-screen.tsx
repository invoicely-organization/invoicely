import { CompanySectionNav, useCompany } from '../../entities/company';
import { CompanyEditForm } from '../../features/company-edit';
import { CompanyTransfer } from '../../features/company-transfer';
import { ApiError } from '../../shared/api';
import { PageState } from '../../shared/components';
import { formatDate } from '../../shared/date';
import { Card, CardContent } from '../../shared/ui/card';
import { BankAccountsSection } from './bank-accounts-section';
import { CompanyFindings } from './company-findings';
import { companyCardTexts } from './texts';

interface CompanyCardScreenProps {
  readonly companyId: string;
}

// "/c/$companyId": the card of a company (ADR-001 §3; INV-82 К6, К9, К12): the name, the ЕИК, "Води се от" and the data
// with "Запиши". Without an access the api answers 403 and nothing of the company is shown (ADR-001 §11).
export function CompanyCardScreen({ companyId }: CompanyCardScreenProps) {
  const company = useCompany(companyId);

  if (company.isError) {
    const noAccess = company.error instanceof ApiError && company.error.status === 403;
    return (
      <PageState
        kind="error"
        title={noAccess ? companyCardTexts.noAccess : companyCardTexts.loadError}
        onRetry={() => void company.refetch()}
      />
    );
  }
  if (company.data === undefined) return <PageState kind="loading" />;

  const c = company.data;
  return (
    <section key={c.id} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display font-bold tracking-tight">{c.name}</h1>
        <p className="font-mono text-sm tabular-nums text-muted-foreground">{companyCardTexts.eik(c.eik)}</p>
        <p className="text-sm">
          {companyCardTexts.keptSince(formatDate(c.startDate))}
          {c.registeredOn !== null && companyCardTexts.registeredOn(formatDate(c.registeredOn))}
        </p>
      </div>
      <CompanySectionNav companyId={c.id} current="data" />
      {/* INV-84: the open findings of the checks of the company. */}
      <CompanyFindings companyId={c.id} />
      <Card>
        <CardContent>
          <CompanyEditForm company={c} />
        </CardContent>
      </Card>
      <BankAccountsSection companyId={c.id} />
      {/* INV-87: "Премести в друга кантора", at the bottom of the page. */}
      <CompanyTransfer company={c} />
    </section>
  );
}
