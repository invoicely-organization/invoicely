import { Fragment } from 'react';
import { Link } from '@tanstack/react-router';
import type { Company } from '../../services/companies';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { CompanySectionNav } from '../../fragments/company/company-section-nav';
import { useCompany } from '../../services/companies';
import { CompanyEditForm } from '../../fragments/company-edit/company-edit-form';
import { CompanyTransfer } from '../../fragments/company-transfer/company-transfer';
import { PageState } from '../../components/page-state';
import { formatDate } from '../../helpers/date';
import { Card, CardContent } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { BankAccountsSection } from '../../fragments/bank-accounts/bank-accounts-section';
import { CompanyFindings } from '../../fragments/findings/company-findings';
import { t } from '../../i18n/t';

interface CompanyCardScreenProps {
  readonly companyId: string;
}

// INV-217 К1: the muted line under the title, „Фирма А ЕООД · ЕИК 175074752 · Води се от 01.12.2026“, with
// „Регистрирана на“ at its end when the company has it (INV-83). Each part is its own element, so it is found by itself;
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

// "/c/$companyId": „Данни на фирмата“, the card of a company (ADR-001 §3; INV-82 К6, К9, К12). INV-217 К1, К2: the start
// of the screen is PageHeader: „Табло“, the title „Данни на фирмата“ and under it the line of the company; then the
// sections of the card (in every state, as on „Периоди“ and „Сметкоплан“), the findings, the data with „Запиши“ (the one
// orange button of the screen), the bank accounts and „Премести в друга кантора“. К3: without an access the api answers
// 403 and only „Нямаш достъп до тази фирма“ with the link to the dashboard is shown, nothing of the company (ADR-001
// §11), as on its other screens (CompanyNoAccess).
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
      </>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        back={<Link to="/">{t('company.back')}</Link>}
        title={t('company.sections.data')}
        description={c === undefined ? undefined : <CompanyLine company={c} />}
      />
      <CompanySectionNav companyId={companyId} current="data" />
      {body}
    </section>
  );
}
