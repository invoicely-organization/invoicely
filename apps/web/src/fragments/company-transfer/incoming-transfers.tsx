import { useQueryClient } from '@tanstack/react-query';
import { companyKeys } from '../../services/companies';
import type { CompanyTransfer as Transfer } from '../../services/transfers';
import { transferKeys, usePendingTransfersInto } from '../../services/transfers';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { acceptCompanyTransfer, declineCompanyTransfer } from '../../services/generated';
import { PageState } from '../../components/page-state';
import { useRunOnce } from '../../components/use-run-once';
import { formatDateSofia, formatTimeSofia } from '../../helpers/date';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';

interface IncomingTransfersProps {
  readonly workspaceId: string | undefined;
}

// The requests to move a company into the workspace, above the list of "Табло" (INV-87 К4, К17, К18): one outlined card
// each. Without a pending request there is nothing here, not even an empty place; a failed read says so with "Опитай
// пак" (ADR-001 §13).
export function IncomingTransfers({ workspaceId }: IncomingTransfersProps) {
  const list = usePendingTransfersInto(workspaceId);
  if (list.isError && list.data === undefined) {
    return <PageState kind="error" title={t('companyTransfer.requestsLoadError')} onRetry={() => void list.refetch()} />;
  }
  const items = list.data?.items ?? [];
  if (workspaceId === undefined || items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-stack">
      {items.map((t) => (
        <li key={t.id}>
          <TransferRequestRow workspaceId={workspaceId} transfer={t} />
        </li>
      ))}
    </ul>
  );
}

interface TransferRequestRowProps {
  readonly workspaceId: string;
  readonly transfer: Transfer;
}

// "Приеми" moves the company into the workspace (К5, К18): the row goes, the toast names the company and the list has
// it. "Откажи" declines (К7, К18). A refusal of the api (К10, К11, К12) is a toast with its message and the row stays;
// one press at a time, each with its own Idempotency-Key (ADR-001 §11).
function TransferRequestRow({ workspaceId, transfer }: TransferRequestRowProps) {
  const queryClient = useQueryClient();
  const once = useRunOnce();
  const acceptIntent = useIntent({ transferId: transfer.id, version: transfer.version, action: 'accept' });
  const declineIntent = useIntent({ transferId: transfer.id, version: transfer.version, action: 'decline' });

  async function answer(accepted: boolean): Promise<void> {
    await once.run(async () => {
      const intent = accepted ? acceptIntent : declineIntent;
      const send = accepted ? acceptCompanyTransfer : declineCompanyTransfer;
      try {
        await send(workspaceId, transfer.id, { version: transfer.version }, { 'Idempotency-Key': intent.key });
        intent.complete();
        toast.success(accepted ? t('companyTransfer.accepted', { company: transfer.companyName }) : t('companyTransfer.declined'));
      } catch (failure) {
        toast.error(failure instanceof ApiError ? failure.message : t('companyTransfer.failed'));
      }
      // ADR-001 §4: the requests of the workspace and, after a move, the list of its companies.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: transferKeys.intoWorkspace(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: companyKeys.dashboardAll(workspaceId) }),
      ]);
    });
  }

  return (
    <Card variant="outlined">
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-semibold">{t('companyTransfer.rowTitle', { company: transfer.companyName, workspace: transfer.fromWorkspaceName })}</p>
          <p className="text-sm text-muted-foreground">
            {t('companyTransfer.requestedAt', { date: formatDateSofia(transfer.requestedAt), time: formatTimeSofia(transfer.requestedAt) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="warning">{t('companyTransfer.chip')}</Badge>
          <Button type="button" variant="outline" aria-disabled={once.pending} onClick={() => void answer(true)}>
            {t('companyTransfer.accept')}
          </Button>
          <Button type="button" variant="outline" aria-disabled={once.pending} onClick={() => void answer(false)}>
            {t('companyTransfer.decline')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
