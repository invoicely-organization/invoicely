import { Fragment } from 'react';
import type { Company } from '../../services/companies';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { useCompanies, useCompany } from '../../services/companies';
import { useWorkspaces } from '../../fragments/sidebar/use-workspaces';
import { CompanyEditForm } from '../../fragments/company-edit/company-edit-form';
import { PageState } from '../../components/page-state';
import { formatDate } from '../../helpers/date';
import { Badge } from '../../components/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

interface CompanyCardScreenProps {
  readonly companyId: string;
}

// The muted line under the title, „Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026“, with
// „Регистрирана на“ at its end when the company has it. Each part is its own element, so it is found by itself;
// on a phone the line breaks only between the parts, except inside a long name.
function CompanyLine({ company }: { readonly company: Company }) {
  const facts = [
    t('companyCard.eik', { eik: company.eik }),
    t('companyCard.keptSince', { date: formatDate(company.startDate) }),
    ...(company.registeredOn === null ? [] : [t('companyCard.registeredOn', { date: formatDate(company.registeredOn) })]),
  ];
  return (
    <>
      <span>{company.name}</span>
      {facts.map((fact) => (
        <Fragment key={fact}>
          {t('companyCard.separator')}
          <span className="whitespace-nowrap">{fact}</span>
        </Fragment>
      ))}
    </>
  );
}

// „Достъп до фирмата“ (the prototype's CompanyA): the people with an access to the company, as the list of the
// companies of its workspace gives them (names only). A member with all companies changes them in „Хора и достъп“.
function CompanyAccess({ company }: { readonly company: Company }) {
  const { workspaces } = useWorkspaces();
  const list = useCompanies(company.workspaceId, '');
  const people = list.data?.find((c) => c.id === company.id)?.people;
  if (people === undefined) return null;
  const manages = workspaces.find((w) => w.id === company.workspaceId)?.manages === true;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('companyCard.access')}</h2>
        </CardTitle>
        <CardDescription>{manages ? t('companyCard.accessManaged') : t('companyCard.accessLead')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {people.map((p) => (
          <Badge key={p.userId} variant="outline" className="max-w-full wrap-break-word whitespace-normal">
            {p.fullName}
          </Badge>
        ))}
      </CardContent>
    </Card>
  );
}

// "/c/$companyId": „Данни на фирмата“, the card of a company. The start of the screen is
// PageHeader: the title „Данни на фирмата“ and under it the line of the company; then the data with „Запиши“ (the one
// orange button of the screen), and under it „Достъп до фирмата“. The bank accounts are a section of their own (/c/$companyId/bank-accounts). Without an access the api answers
// 403 and only „Нямаш достъп до тази фирма“ with the link to the list of the companies is shown, nothing of the
// company, as on its other screens (CompanyNoAccess).
export function CompanyCardScreen({ companyId }: CompanyCardScreenProps) {
  const company = useCompany(companyId);

  if (isNoAccess(company.error)) return <CompanyNoAccess />;

  const c = company.data;
  let body;
  if (company.isError && c === undefined) {
    body = <PageState kind="error" title={t('companyCard.loadError')} onRetry={() => void company.refetch()} />;
  } else if (c === undefined) {
    body = <PageState kind="loading" />;
  } else {
    body = (
      <>
        <Card>
          <CardContent>
            <CompanyEditForm company={c} />
          </CardContent>
        </Card>
        <CompanyAccess company={c} />
      </>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        title={t('companySections.data')}
        description={c === undefined ? undefined : <CompanyLine company={c} />}
      />
      {body}
    </section>
  );
}
