import type { ReactElement } from 'react';
import { CircleAlertIcon } from 'lucide-react';
import { formatDateSofia, formatTimeSofia } from '../../helpers/date';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { useCompanyRefresh } from './use-company-refresh';
import { t } from '../../i18n/t';

interface CompanyRefreshHeaderProps {
  readonly companyId: string;
  // The name of the company, the muted line under the title (К20); empty while it loads.
  readonly companyName: string | undefined;
  readonly title: string;
  // The link back: „Табло“ on „Задачи“, „Задачи“ on „Срокове“ (К20).
  readonly back: ReactElement;
}

// The header of „Задачи“ and „Срокове“ (INV-86 К11, К13, К20, К21): the link back, the title, the name of the company
// and, top right, the muted „Последна проверка: 30.11.2026, 14:05“ with „Провери сега“, white with an outline (the one
// orange action of the screen is in its body). Under it the error of a refresh that failed, with „Опитай пак“.
export function CompanyRefreshHeader({ companyId, companyName, title, back }: CompanyRefreshHeaderProps) {
  const refresh = useCompanyRefresh(companyId);
  const at = refresh.refreshedAt;

  return (
    <>
      <PageHeader
        back={back}
        title={title}
        description={companyName}
        actions={
          <>
            {at !== null && <p className="text-sm text-muted-foreground">{t('companyRefresh.lastCheck', { date: formatDateSofia(at), time: formatTimeSofia(at) })}</p>}
            <Button variant="outline" disabled={refresh.running} aria-busy={refresh.running} onClick={refresh.start}>
              {t('companyRefresh.refresh')}
            </Button>
          </>
        }
      />
      {refresh.failure !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{refresh.failure.message}</p>
            {/* On the soft red the muted grey is below 4.5:1, so the code is in the text colour, smaller. */}
            {refresh.failure.code !== '' && <p className="text-sm">{t('companyRefresh.code', { code: refresh.failure.code })}</p>}
            <Button variant="outline" onClick={refresh.start}>
              {t('companyRefresh.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
