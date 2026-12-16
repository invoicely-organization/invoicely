import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from '../../components/button';
import { formatDecimalText } from '../../components/decimal-text';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { PageState } from '../../components/page-state';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { formatDate } from '../../helpers/date';
import { formatMoney, formatUnitPrice } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import { DOCUMENT_REASON_MAX_LENGTH } from '@invoicely/shared';
import {
  useDownloadPdf,
  useDownloadUbl,
  useDraftFrom,
  useSalesDocument,
  useSetPayment,
  useVoidDocument,
  type DraftFrom,
  type SalesDocument,
  type SalesDocumentLink,
} from '../../services/sales-documents';
import { DraftForm } from './draft-form';
import { Totals } from './invoice-fields';
import { salesKindName, salesStateBadge } from './invoice-values';
import { pendingSaveOf } from './use-draft';

interface SalesDocumentPanelProps {
  readonly companyId: string;
  readonly documentId: string;
  readonly onClose: () => void;
  /** Another document opens in the panel: one this one is tied to, or a draft just made from it. */
  readonly onOpen: (documentId: string) => void;
}

// The panel of a sales document beside the register (on a narrow screen in its place). A draft is changed right here
// (draft-form.tsx) and keeps itself; an issued or a void document shows what it is, its state, the two dates, how it
// is paid, the counterparty as it was at the issuing, the lines and the sums, with „Платена“ or „Неплатена“ and the
// PDF, and nothing of it is changed. From an issued one: „КИ“ and „ДИ“ (an invoice), „Фактура по нея“ (a proforma)
// and „Анулирай“ with its reason; from a void one „Нов документ на негово място“. Above, what the document is tied
// to; under the sums „Свързани“: the documents tied to it, each opened from there. A document of another company and one that does not exist are the same answer
// of the api.
export function SalesDocumentPanel({ companyId, documentId, onClose, onOpen }: SalesDocumentPanelProps) {
  // A draft closed a moment ago may still be sending what was typed last: the panel opens with what the api kept.
  const [waiting, setWaiting] = useState(() => pendingSaveOf(documentId) !== undefined);
  useEffect(() => {
    const save = pendingSaveOf(documentId);
    if (save === undefined) return undefined;
    let open = true;
    void save.finally(() => {
      if (open) setWaiting(false);
    });
    return () => {
      open = false;
    };
  }, [documentId]);

  if (waiting) {
    return (
      <Frame document={undefined} onClose={onClose} onOpen={onOpen}>
        <PageState kind="loading" />
      </Frame>
    );
  }
  return <Loaded companyId={companyId} documentId={documentId} onClose={onClose} onOpen={onOpen} />;
}

function Loaded({ companyId, documentId, onClose, onOpen }: SalesDocumentPanelProps) {
  const document = useSalesDocument(companyId, documentId);
  const { data } = document;

  let body;
  if (data?.status === 'draft') body = <DraftForm key={data.id} companyId={companyId} document={data} onClose={onClose} />;
  else if (data !== undefined) body = <Summary companyId={companyId} document={data} onOpen={onOpen} />;
  else if (document.error instanceof ApiError && document.error.status === 404) body = <p role="alert">{document.error.message}</p>;
  else if (document.isError) body = <PageState kind="error" title={t('sales.panel.loadError')} onRetry={() => void document.refetch()} />;
  else body = <PageState kind="loading" />;

  return (
    <Frame document={data} onClose={onClose} onOpen={onOpen}>
      {body}
    </Frame>
  );
}

// „Фактура № 0000000101“.
function titleOf(document: { readonly kind: string; readonly number: string }): string {
  return t('sales.docTitle', { kind: salesKindName(document.kind), number: document.number });
}

interface FrameProps {
  readonly document: SalesDocument | undefined;
  readonly onClose: () => void;
  readonly onOpen: (documentId: string) => void;
  readonly children: ReactNode;
}

function Frame({ document, onClose, onOpen, children }: FrameProps) {
  // What the document points to: „Към фактура № … от …“, „По проформа № … от …“, „На мястото на анулиран № … от …“.
  const links = (['corrects', 'basedOn', 'replaces'] as const).flatMap((relation) => {
    const other = document?.[relation] ?? null;
    return other === null ? [] : [{ relation, other }];
  });
  return (
    <section aria-label={t('sales.panel.label')} className="flex flex-col gap-4 rounded-3xl bg-card p-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {document !== undefined && (
            <>
              <p className="flex items-center gap-2 text-xs font-semibold tracking-label text-muted-foreground uppercase">
                {salesKindName(document.kind)}
                {document.status === 'draft' && <StatusBadge {...salesStateBadge(document.state)} />}
              </p>
              <h2 className="text-lg font-bold tabular-nums">{document.number}</h2>
              {links.map(({ relation, other }) => (
                <button
                  key={relation}
                  type="button"
                  className="block rounded-xs text-left text-sm text-muted-foreground underline decoration-border decoration-2 underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onOpen(other.id)}
                >
                  {t(`sales.link.${relation}`, { number: other.number, date: formatDate(other.issueDate) })}
                </button>
              ))}
            </>
          )}
        </div>
        <IconButton label={t('ui.close')} icon={X} onClick={onClose} />
      </div>
      {children}
    </section>
  );
}

function Summary({ companyId, document, onOpen }: { readonly companyId: string; readonly document: SalesDocument; readonly onOpen: (documentId: string) => void }) {
  const payment = useSetPayment(companyId);
  const draftFrom = useDraftFrom(companyId);
  const [voiding, setVoiding] = useState(false);
  // One Idempotency-Key for each draft asked from this document: a second click before the answer makes no second one.
  const keys = useRef(new Map<DraftFrom, string>());
  const { counterparty, state } = document;
  const issued = document.status === 'issued';
  const paid = state === 'paid';

  // „КИ“, „ДИ“, „Фактура по нея“, „Нов документ на негово място“: the draft is made at once and opens in the panel.
  function make(what: DraftFrom): void {
    const key = keys.current.get(what) ?? crypto.randomUUID();
    keys.current.set(what, key);
    draftFrom.mutate(
      { documentId: document.id, make: what, key },
      {
        onSuccess: (draft) => {
          keys.current.delete(what);
          onOpen(draft.id);
        },
        onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.action.failed')),
      },
    );
  }
  const making = draftFrom.isPending;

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
          {document.kind !== 'proforma' && <UblButton companyId={companyId} documentId={document.id} />}
          {document.kind === 'invoice' && (
            <>
              <Button size="sm" variant="outline" aria-label={t('sales.action.creditNoteLabel')} disabled={making} onClick={() => make('credit_note')}>
                {t('sales.action.creditNote')}
              </Button>
              <Button size="sm" variant="outline" aria-label={t('sales.action.debitNoteLabel')} disabled={making} onClick={() => make('debit_note')}>
                {t('sales.action.debitNote')}
              </Button>
            </>
          )}
          {document.kind === 'proforma' && (
            <Button size="sm" variant="outline" disabled={making} onClick={() => make('invoice')}>
              {t('sales.action.invoiceByProforma')}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-destructive" aria-expanded={voiding} onClick={() => setVoiding(true)}>
            {t('sales.action.void')}
          </Button>
        </div>
      )}
      {issued && voiding && <VoidForm companyId={companyId} document={document} onDone={() => setVoiding(false)} />}
      {document.status === 'void' && !document.fillsGap && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={making} aria-busy={making} onClick={() => make('replacement')}>
            {t('sales.action.replacement')}
          </Button>
        </div>
      )}
      {issued && (
        <p className="text-sm text-muted-foreground wrap-break-word">
          {[
            t('invoices.summary.payment', { method: t(`invoices.payment.${document.paymentMethod}`) }),
            document.orderReference === null ? null : t('invoices.summary.order', { number: document.orderReference }),
          ]
            .filter((part) => part !== null)
            .join(t('sales.panel.separator'))}
        </p>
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
                  {t('sales.panel.line', { quantity: formatDecimalText(line.quantity), unit: unitShortName(line.unitCode), price: formatUnitPrice(line.unitPrice ?? '0', document.currency) })}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{formatMoney(line.netCents, document.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {document.lines.length > 0 && <Totals document={document} />}
      {document.reason !== null && <p className="text-sm text-muted-foreground wrap-break-word">{t('sales.panel.reason', { reason: document.reason })}</p>}
      {document.voidReason !== null && <p className="text-sm text-muted-foreground wrap-break-word">{t('sales.panel.voidReason', { reason: document.voidReason })}</p>}
      {document.note !== null && <p className="text-sm whitespace-pre-line wrap-break-word">{document.note}</p>}
      {document.related.length > 0 && <Related documents={document.related} onOpen={onOpen} />}
    </>
  );
}

// „Свързани“: the notes to the invoice, the invoice by the proforma, the document made in the place of the void one;
// a click opens it in the panel.
function Related({ documents, onOpen }: { readonly documents: readonly SalesDocumentLink[]; readonly onOpen: (documentId: string) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-semibold">{t('sales.related')}</p>
      <ul aria-label={t('sales.related')} className="flex flex-col">
        {documents.map((other) => (
          <li key={other.id}>
            <button
              type="button"
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onOpen(other.id)}
            >
              <span className="tabular-nums">{titleOf(other)}</span>
              <StatusBadge {...salesStateBadge(other.state)} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// „Анулирай“: it says first that the number stays taken for good and the document stays visible, and asks for the
// reason; without one the button is off.
function VoidForm({ companyId, document, onDone }: { readonly companyId: string; readonly document: SalesDocument; readonly onDone: () => void }) {
  const voidDocument = useVoidDocument(companyId);
  const [reason, setReason] = useState('');
  // One Idempotency-Key for a reason: a second click voids nothing twice.
  const keys = useRef(new Map<string, string>());
  const typed = reason.trim();

  function submit(): void {
    const key = keys.current.get(typed) ?? crypto.randomUUID();
    keys.current.set(typed, key);
    voidDocument.mutate(
      { documentId: document.id, reason: typed, key },
      { onSuccess: onDone, onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.void.failed')) },
    );
  }

  return (
    <div role="group" aria-label={t('sales.void.title', { document: titleOf(document) })} className="flex flex-col gap-2 rounded-xl bg-destructive-soft p-3">
      <p className="text-sm font-semibold text-destructive wrap-break-word">{t('sales.void.title', { document: titleOf(document) })}</p>
      <p className="text-xs text-muted-foreground">{t('sales.void.warning')}</p>
      <Input
        type="text"
        autoFocus
        autoComplete="off"
        aria-label={t('sales.void.reason')}
        placeholder={t('sales.void.reason')}
        maxLength={DOCUMENT_REASON_MAX_LENGTH}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="flex gap-2">
        <Button size="sm" variant="destructive" disabled={typed === '' || voidDocument.isPending} aria-busy={voidDocument.isPending} onClick={submit}>
          {t('sales.action.void')}
        </Button>
        <Button size="sm" variant="ghost" disabled={voidDocument.isPending} onClick={onDone}>
          {t('sales.void.cancel')}
        </Button>
      </div>
    </div>
  );
}

// „Свали PDF“ of an issued document: a click makes the file and saves it; when it fails, a line under the buttons
// says so and the button stays for another try.
function PdfButton({ companyId, documentId }: { readonly companyId: string; readonly documentId: string }) {
  const download = useDownloadPdf(companyId, documentId);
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

// „Свали UBL“ of an issued invoice or note (a proforma has no UBL file): a click makes the file of the e-invoice and
// saves it. A document the standard cannot hold has no file: the line under the buttons says why, in the words of the
// api.
function UblButton({ companyId, documentId }: { readonly companyId: string; readonly documentId: string }) {
  const download = useDownloadUbl(companyId, documentId);
  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={download.isPending} aria-busy={download.isPending} onClick={() => download.mutate()}>
        <Download aria-hidden="true" />
        {t('invoices.downloadUbl')}
      </Button>
      {download.isError && (
        <p role="alert" className="w-full text-sm text-destructive wrap-break-word">
          {download.error instanceof ApiError && download.error.code === 'NO_UBL' ? download.error.message : t('invoices.ublFailed')}
        </p>
      )}
    </>
  );
}
