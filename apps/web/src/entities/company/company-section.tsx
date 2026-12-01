import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { ApiError } from '../../shared/api';
import { PageState } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { type CompanySectionKey, CompanySectionNav } from './company-section-nav';
import { useCompany } from './company-queries';
import { companyTexts } from './texts';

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

function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

// A read-only section of the card of a company (INV-83: „Периоди“, „Сметкоплан“): the name of the company, the
// sections, the title and the data, with the four states of ADR-001 §13. Without an access the api answers 403 and nothing
// of the company is shown, only „Нямаш достъп до тази фирма“ and the way back (ADR-001 §11).
export function CompanySection<T>(props: CompanySectionProps<T>) {
  const { companyId, section, title, description, query, loadError, empty, isEmpty, children } = props;
  const company = useCompany(companyId);

  if (isForbidden(company.error) || isForbidden(query.error)) {
    return (
      <PageState
        kind="empty"
        title={companyTexts.noAccess}
        action={
          <Button asChild variant="outline">
            <Link to="/">{companyTexts.toDashboard}</Link>
          </Button>
        }
      />
    );
  }

  let body: ReactNode;
  if (query.isError) {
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
      <div className="flex flex-col gap-2">
        {company.data !== undefined && <p className="text-sm text-muted-foreground">{company.data.name}</p>}
        <h1 className="text-display font-bold tracking-tight">{title}</h1>
        <p className="text-muted-foreground">{description}</p>
      </div>
      <CompanySectionNav companyId={companyId} current={section} />
      {body}
    </section>
  );
}
