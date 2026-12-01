import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { ApiError } from '../../shared/api';
import { PageState } from '../../shared/components';
import { Alert, AlertDescription } from '../../shared/ui/alert';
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

// A read-only section of the card of a company (INV-83: „Периоди“, „Сметкоплан“): the title, under it one muted line
// „{фирма} · {описание}“ (as the screens of the prototype, D1-dokumenti.png), the sections and the data, with the four
// states of ADR-001 §13. Without an access the api answers 403 and nothing of the company is shown, only „Нямаш достъп
// до тази фирма“ with the link to the dashboard (ADR-001 §11), as on „Номерация“.
export function CompanySection<T>(props: CompanySectionProps<T>) {
  const { companyId, section, title, description, query, loadError, empty, isEmpty, children } = props;
  const company = useCompany(companyId);

  if (isForbidden(company.error) || isForbidden(query.error)) {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon aria-hidden="true" />
        <AlertDescription>
          <p>{companyTexts.noAccess}</p>
          <Link to="/" className="font-medium underline underline-offset-4 hover:no-underline">
            {companyTexts.toDashboard}
          </Link>
        </AlertDescription>
      </Alert>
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
        <h1 className="text-display font-bold tracking-tight">{title}</h1>
        {company.data !== undefined && (
          <p className="text-muted-foreground">{companyTexts.subtitle(company.data.name, description)}</p>
        )}
      </div>
      <CompanySectionNav companyId={companyId} current={section} />
      {body}
    </section>
  );
}
