import { Link } from '@tanstack/react-router';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { CounterpartyForm } from '../../fragments/counterparties/counterparty-form';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { useCounterparty } from '../../services/counterparties';

interface CounterpartyCardScreenProps {
  readonly companyId: string;
  readonly counterpartyId: string;
}

// The card of a counterparty (INV-223 К11, К12, К15; the sketch of the card) at
// /c/$companyId/counterparties/$counterpartyId: a page titled with its name, with the link back to the list and one main
// action, „Запиши“. The states of ADR-001 §13: a counterparty that is not in this company is „Контрагентът не е
// намерен“; 403 is only "Нямаш достъп до тази фирма" (ADR-001 §11).
export function CounterpartyCardScreen({ companyId, counterpartyId }: CounterpartyCardScreenProps) {
  const company = useCompany(companyId);
  const counterparty = useCounterparty(companyId, counterpartyId);

  if (isNoAccess(company.error) || isNoAccess(counterparty.error)) return <CompanyNoAccess />;

  let body;
  if (counterparty.data !== undefined) {
    body = (
      <Card>
        <CardContent>
          <CounterpartyForm key={counterparty.data.id} companyId={companyId} counterparty={counterparty.data} />
        </CardContent>
      </Card>
    );
  } else if (counterparty.error instanceof ApiError && counterparty.error.status === 404) {
    body = <PageState kind="empty" title={t('counterparties.notFound')} />;
  } else if (counterparty.isError) {
    body = <PageState kind="error" title={t('counterparties.loadError')} onRetry={() => void counterparty.refetch()} />;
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
        title={counterparty.data?.name ?? t('counterparties.cardTitle')}
        description={company.data?.name}
      />
      {body}
    </section>
  );
}
