import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { PageState } from '../../components/page-state';
import { PageHeader } from '../../components/page-header';
import { CompanyNoAccess, isNoAccess } from './company-no-access';
import { type CompanySectionKey, CompanySectionNav } from './company-section-nav';
import { useCompany } from '../../services/companies';
import { t } from '../../i18n/t';

// What the section needs of its query: the states of ADR-001 §13.
interface SectionQuery<T> {
  readonly data: T | undefined;
  readonly error: unknown;
  readonly isError: boolean;
  readonly refetch: () => unknown;
}

interface CompanySectionProps<T> {
  readonly companyId: string;
  readonly section: Exclude<CompanySectionKey, 'data'>;
  readonly title: string;
  readonly description: string;
  readonly query: SectionQuery<T>;
  readonly loadError: string;
  // The text of the empty state (ADR-001 §13), shown when `isEmpty` says the data has nothing to show.
  readonly empty: string;
  readonly isEmpty: (data: T) => boolean;
  readonly children: (data: T) => ReactNode;
}

// A read-only section of the card of a company (INV-83: „Периоди“, „Сметкоплан“; INV-86: „Задачи“, „Срокове“): the
// start of the screen (PageHeader, INV-217: „Табло“, the title, under it one muted line „{фирма} · {описание}“ as the
// screens of the prototype, D1-dokumenti.png), the sections and the data, with the four states of ADR-001 §13. Without
// an access the api answers 403 and nothing of the company is shown, only „Нямаш достъп до тази фирма“ with the link to
// the dashboard (ADR-001 §11), as on „Данни на фирмата“ and „Номерация“.
export function CompanySection<T>(props: CompanySectionProps<T>) {
  const { companyId, section, title, description, query, loadError, empty, isEmpty, children } = props;
  const company = useCompany(companyId);

  if (isNoAccess(company.error) || isNoAccess(query.error)) {
    return <CompanyNoAccess />;
  }

  // The error is for a first load: a refresh in the background that fails keeps what is shown (ADR-001 §13).
  let body: ReactNode;
  if (query.isError && query.data === undefined) {
    body = <PageState kind="error" title={loadError} onRetry={() => void query.refetch()} />;
  } else if (query.data === undefined) {
    body = <PageState kind="loading" />;
  } else if (isEmpty(query.data)) {
    body = <PageState kind="empty" title={empty} />;
  } else {
    body = children(query.data);
  }

  return (
    <section className="flex flex-col gap-6">
      {/* INV-217: the start of the screen, as on every screen of a company: „Табло“, the title and the muted line. */}
      <PageHeader
        back={<Link to="/">{t('company.back')}</Link>}
        title={title}
        description={company.data === undefined ? undefined : t('company.subtitle', { company: company.data.name, description })}
      />
      <CompanySectionNav companyId={companyId} current={section} />
      {body}
    </section>
  );
}
