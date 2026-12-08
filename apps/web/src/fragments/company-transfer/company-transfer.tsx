import { useQueryClient } from '@tanstack/react-query';
import type { Company } from '../../services/companies';
import type { CompanyTransfer as Transfer } from '../../services/transfers';
import { transferKeys, usePendingTransferOf } from '../../services/transfers';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { cancelCompanyTransfer } from '../../services/generated';
import { PageState } from '../../components/page-state';
import { useRunOnce } from '../../components/use-run-once';
import { Button } from '../../components/button';
import { toast } from '../../components/toast';
import { TransferRequestDialog } from './transfer-request-dialog';
import { t } from '../../i18n/t';

interface CompanyTransferProps {
  readonly company: Company;
}

// The bottom of "Данни на фирмата" (INV-87 К15, К16): "Премести в друга кантора", or, while a request is pending,
// "Чака приемане от …" with "Откажи заявката" in its place. Only for an accountant of the company: the owner of a
// company only views it (ADR-004 "Роли"). Nothing while the request is read; a failed read says so with "Опитай пак"
// (ADR-001 §13), not the link, which could ask a second time.
export function CompanyTransfer({ company }: CompanyTransferProps) {
  const requests = usePendingTransferOf(company.id);
  if (company.role !== 'accountant' || requests.isPending) return null;
  if (requests.isError && requests.data === undefined) {
    return <PageState kind="error" title={t('companyTransfer.loadError')} onRetry={() => void requests.refetch()} />;
  }
  if (requests.transfer !== undefined) return <PendingTransfer companyId={company.id} transfer={requests.transfer} />;
  return <TransferRequestDialog companyId={company.id} companyName={company.name} />;
}

interface PendingTransferProps {
  readonly companyId: string;
  readonly transfer: Transfer;
}

// "Откажи заявката" (К8, К16): the request is cancelled, the toast says so and the link comes back. A request that was
// answered meanwhile is a 409: its message is the toast and the state is read again.
function PendingTransfer({ companyId, transfer }: PendingTransferProps) {
  const queryClient = useQueryClient();
  const once = useRunOnce();
  const intent = useIntent({ transferId: transfer.id, version: transfer.version });

  async function cancel(): Promise<void> {
    await once.run(async () => {
      try {
        await cancelCompanyTransfer(companyId, transfer.id, { version: transfer.version }, { 'Idempotency-Key': intent.key });
        intent.complete();
        queryClient.setQueryData(transferKeys.ofCompany(companyId), { items: [], nextCursor: null });
        toast.success(t('companyTransfer.cancelled'));
      } catch (failure) {
        toast.error(failure instanceof ApiError ? failure.message : t('companyTransfer.failed'));
      }
      await queryClient.invalidateQueries({ queryKey: transferKeys.ofCompany(companyId) });
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm">{t('companyTransfer.waiting', { email: transfer.toEmail })}</p>
      <Button type="button" variant="outline" aria-disabled={once.pending} aria-busy={once.pending} onClick={() => void cancel()}>
        {t('companyTransfer.cancel')}
      </Button>
    </div>
  );
}
