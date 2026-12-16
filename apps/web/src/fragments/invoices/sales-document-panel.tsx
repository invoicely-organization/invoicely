import { Navigate } from '@tanstack/react-router';
import { Download, X } from 'lucide-react';
import { Button } from '../../components/button';
import { formatDecimalText } from '../../components/decimal-text';
import { IconButton } from '../../components/icon-button';
import { PageState } from '../../components/page-state';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { formatDate } from '../../helpers/date';
import { formatMoney, formatUnitPrice } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { useDownloadIssuedInvoicePdf } from '../../services/issued-invoices';
import { useSalesDocument, useSetPayment, type SalesDocument } from '../../services/sales-documents';
import { Grounds, TotalsRows } from './invoice-fields';
import { salesKindName, salesStateBadge } from './invoice-values';

interface SalesDocumentPanelProps {
  readonly companyId: string;
  readonly documentId: string;
  readonly onClose: () => void;
}

// The panel of a sales document beside the register (on a narrow screen in its place): what the document is, its
// state, the two dates, the counterparty as it was at the issuing, the lines and the sums, with „Платена“ or
// „Неплатена“ and the PDF of an issued one. Nothing of the document is changed here. A draft has no panel: its address
// leads to its form. A document of another company and one that does not exist are the same answer of the api.
export function SalesDocumentPanel({ companyId, documentId, onClose }: SalesDocumentPanelProps) {
  const document = useSalesDocument(companyId, documentId);

  if (document.data?.status === 'draft') {
    return <Navigate to="/c/$companyId/sales/invoices/$invoiceId/edit" params={{ companyId, invoiceId: documentId }} replace />;
  }

  let body;
  if (document.data !== undefined) body = <Summary companyId={companyId} document={document.data} />;
  else if (document.error instanceof ApiError && document.error.status === 404) body = <p role="alert">{document.error.message}</p>;
  else if (document.isError) body = <PageState kind="error" title={t('sales.panel.loadError')} onRetry={() => void document.refetch()} />;
  else body = <PageState kind="loading" />;

  const { data } = document;
  return (
    <section aria-label={t('sales.panel.label')} className="flex flex-col gap-4 rounded-3xl bg-card p-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {data !== undefined && (
            <>
              <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">{salesKindName(data.kind)}</p>
              <h2 className="text-lg font-bold tabular-nums">{data.number}</h2>
            </>
          )}
        </div>
        <IconButton label={t('ui.close')} icon={X} onClick={onClose} />
      </div>
      {body}
    </section>
  );
}

function Summary({ companyId, document }: { readonly companyId: string; readonly document: SalesDocument }) {
  const payment = useSetPayment(companyId);
  const { counterparty, totals, state } = document;
  const issued = document.status === 'issued';
  const paid = state === 'paid';

  function setPaid(next: boolean): void {
    payment.mutate(
      { documentId: document.id, paid: next },
      { onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.paymentFailed')) },
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge {...salesStateBadge(state)} />
        <span className="text-sm text-muted-foreground">
          {formatDate(document.issueDate)}
          {issued && !paid && document.dueDate !== null && t('sales.panel.due', { date: formatDate(document.dueDate) })}
          {paid && document.paidOn !== null && t('sales.panel.paidOn', { date: formatDate(document.paidOn) })}
        </span>
      </div>
      {issued && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={paid ? 'secondary' : 'default'} disabled={payment.isPending} aria-busy={payment.isPending} onClick={() => setPaid(!paid)}>
            {t(paid ? 'sales.markUnpaid' : 'sales.markPaid')}
          </Button>
          <PdfButton companyId={companyId} documentId={document.id} />
        </div>
      )}
      {counterparty !== null && (
        <div className="rounded-xl bg-secondary p-3 text-sm">
          <p className="font-semibold wrap-break-word">{counterparty.name}</p>
          <p className="text-muted-foreground wrap-break-word">
            {[
              counterparty.eik === null ? null : t('invoices.party.eik', { eik: counterparty.eik }),
              counterparty.vatNumber === null ? null : t('invoices.party.vat', { vatNumber: counterparty.vatNumber }),
              counterparty.address,
            ]
              .filter((part) => part !== null)
              .join(t('sales.panel.separator'))}
          </p>
        </div>
      )}
      {document.lines.length > 0 && (
        <ul aria-label={t('sales.panel.lines')} className="flex flex-col divide-y text-sm">
          {document.lines.map((line, index) => (
            <li key={index} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 wrap-break-word">
                {line.description}
                <span className="block text-xs text-muted-foreground">
                  {t('sales.panel.line', { quantity: formatDecimalText(line.quantity), unit: unitShortName(line.unitCode), price: formatUnitPrice(line.unitPrice) })}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{formatMoney(line.netCents, document.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {document.lines.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-muted p-3">
          <dl className="flex flex-col gap-1 text-sm">
            <TotalsRows sums={{ vatCents: totals.vatCents, vatBreakdown: document.vatBreakdown }} currency={document.currency} />
            <div className="flex justify-between gap-3 border-t pt-1 text-base font-bold">
              <dt>{t('invoices.totals.label')}</dt> <dd className="tabular-nums">{formatMoney(totals.grossCents, document.currency)}</dd>
            </div>
          </dl>
          <Grounds vatBreakdown={document.vatBreakdown} />
        </div>
      )}
      {document.voidReason !== null && <p className="text-sm text-muted-foreground">{t('sales.panel.voidReason', { reason: document.voidReason })}</p>}
      {document.note !== null && <p className="text-sm whitespace-pre-line wrap-break-word">{document.note}</p>}
    </>
  );
}

// „Свали PDF“ of an issued document: a click makes the file and saves it; when it fails, a line under the buttons
// says so and the button stays for another try.
function PdfButton({ companyId, documentId }: { readonly companyId: string; readonly documentId: string }) {
  const download = useDownloadIssuedInvoicePdf(companyId, documentId);
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={download.isPending} aria-busy={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden="true" />
        {t('invoices.downloadPdf')}
      </Button>
      {download.isError && (
        <p role="alert" className="w-full text-sm text-destructive">
          {t('invoices.pdfFailed')}
        </p>
      )}
    </>
  );
}
