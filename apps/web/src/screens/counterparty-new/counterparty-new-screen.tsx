import { Link } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { CounterpartyCreateForm } from '../../fragments/counterparties/counterparty-create-form';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';

interface CounterpartyNewScreenProps {
  readonly companyId: string;
}

// The page „Нов контрагент“ (INV-223 К3, К15; the sketches of the flow) at /c/$companyId/counterparties/new: a page, not
// a dialog, with the link back to the list and one main action, „Запиши“. It waits for the company (the muted line
// under the title, and the access): 403 is only "Нямаш достъп до тази фирма" (ADR-001 §11).
export function CounterpartyNewScreen({ companyId }: CounterpartyNewScreenProps) {
  const company = useCompany(companyId);

  if (isNoAccess(company.error)) return <CompanyNoAccess />;

  let body;
  if (company.data !== undefined) {
    body = (
      <Card>
        <CardContent>
          <CounterpartyCreateForm companyId={companyId} />
        </CardContent>
      </Card>
    );
  } else if (company.isError) {
    body = <PageState kind="error" title={t('counterparties.companyLoadError')} onRetry={() => void company.refetch()} />;
  } else {
    body = <PageState kind="loading" />;
  }

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        back={
          <Link to="/c/$companyId/counterparties" params={{ companyId }}>
            {t('counterparties.title')}
          </Link>
        }
        title={t('counterparties.newTitle')}
        description={company.data?.name}
      />
      {body}
    </section>
  );
}
