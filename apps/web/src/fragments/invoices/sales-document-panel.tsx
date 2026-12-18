import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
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
  useDraftFrom,
  useSalesDocument,
  useSetPayment,
  useVoidDocument,
  type DraftFrom,
  type SalesDocument,
  type SalesDocumentLink,
} from '../../services/sales-documents';
import { DocumentDownloads } from './document-downloads';
import { ShowDocument } from './document-sheet';
import { DraftForm } from './draft-form';
import { Totals } from './invoice-fields';
import { balanceTextOf, editOf, salesKindName, salesStateBadge, somethingLeft } from './invoice-values';
import { pendingSaveOf } from './use-draft';

interface SalesDocumentPanelProps {
  readonly companyId: string;
  readonly documentId: string;
  /** The form of the document, not its view: only a draft has one. */
  readonly editing: boolean;
  readonly onClose: () => void;
  /** Another document opens in the panel: one this one is tied to. */
  readonly onOpen: (documentId: string) => void;
  /** A draft opens in its form: this one, or one just made from this document. */
  readonly onEdit: (documentId: string) => void;
  /** The form is left: for the panel of the document, or for the register alone (null) after „Изтрий“. */
  readonly onEditClosed: (documentId: string | null) => void;
}

// A sales document open from the register. The panel beside the register (on a narrow screen in its place) is only a
// view, of every document: what it is, its state, the dates, how it is paid, the counterparty, the lines and the sums,
// as far as a draft has them; nothing is changed in it. Of an issued one also „Платена“ or „Неплатена“, the downloads,
// „Покажи документа“ (its sheet, as the counterparty gets it), „КИ“ and „ДИ“ (an invoice), „Фактура по нея“ (a
// proforma) and „Анулирай“ with its reason; of a void one when and by whom it was made void and its downloads. A void
// number that fills a gap is a document too: its issuer, a sentence that says what it is, its PDF and its sheet; it
// has no protocol, no „Редактирай“ and no document in its place. Above, what the document is
// tied to; under the sums „Свързани“: the documents tied to it, each opened from there. „Редактирай“ beside
// „Затвори“ (`editOf`): a draft opens in its form; an issued document is made void, with its reason, and the new draft
// made in its place opens in its form; a void one gets its new document, and this is its only button for it, not while
// a document made in its place stands (that one is under „Свързани“). With `editing` this is the form of a draft
// (draft-form.tsx), which the screen gives its whole width: every new draft opens there, and „Издай“ and „Изтрий“ are
// only there. A document of another company and one that does not exist are the same answer of the api.
export function SalesDocumentPanel(props: SalesDocumentPanelProps) {
  const { documentId, editing, onClose, onOpen, onEditClosed } = props;
  // A form closed a moment ago may still be sending what was typed last: the panel, and the form opened again, start
  // with what the api kept.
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
      <Frame document={undefined} onClose={editing ? () => onEditClosed(documentId) : onClose} onOpen={onOpen}>
        <PageState kind="loading" />
      </Frame>
    );
  }
  return <Loaded {...props} />;
}

function Loaded({ companyId, documentId, editing, onClose, onOpen, onEdit, onEditClosed }: SalesDocumentPanelProps) {
  const document = useSalesDocument(companyId, documentId);
  const { data } = document;
  // Only a draft has a form: an address of the form of another document (the draft was issued a moment ago, here or by
  // a colleague) becomes the address of its panel.
  const notADraft = editing && data !== undefined && data.status !== 'draft';
  useEffect(() => {
    if (notADraft) onEditClosed(documentId);
  }, [notADraft, documentId, onEditClosed]);

  if (data !== undefined && !editing) return <Summary companyId={companyId} document={data} onClose={onClose} onOpen={onOpen} onEdit={onEdit} />;
  if (data?.status === 'draft') {
    return (
      <Frame document={data} onClose={() => onEditClosed(data.id)} onOpen={onOpen}>
        <DraftForm key={data.id} companyId={companyId} document={data} onDeleted={() => onEditClosed(null)} />
      </Frame>
    );
  }

  let body;
  if (document.error instanceof ApiError && document.error.status === 404) body = <p role="alert">{document.error.message}</p>;
  else if (document.isError) body = <PageState kind="error" title={t('sales.panel.loadError')} onRetry={() => void document.refetch()} />;
  else body = <PageState kind="loading" />;

  return (
    <Frame document={undefined} onClose={editing ? () => onEditClosed(null) : onClose} onOpen={onOpen}>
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
  /** „Редактирай“, beside „Затвори“. */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

function Frame({ document, onClose, onOpen, actions, children }: FrameProps) {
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
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">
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
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <IconButton label={t('ui.close')} icon={X} onClick={onClose} />
        </div>
      </div>
      {children}
    </section>
  );
}

interface SummaryProps {
  readonly companyId: string;
  readonly document: SalesDocument;
  readonly onClose: () => void;
  readonly onOpen: (documentId: string) => void;
  readonly onEdit: (documentId: string) => void;
}

function Summary({ companyId, document, onClose, onOpen, onEdit }: SummaryProps) {
  const payment = useSetPayment(companyId);
  const draftFrom = useDraftFrom(companyId);
  const voidDocument = useVoidDocument(companyId);
  // The reason is asked for „Анулирай“, or for „Редактирай“ of an issued document (`replace`).
  const [asking, setAsking] = useState<'void' | 'replace' | null>(null);
  // One Idempotency-Key for each draft asked from this document: a second click before the answer makes no second one.
  const keys = useRef(new Map<DraftFrom, string>());
  // One Idempotency-Key for a reason: a second click voids nothing twice.
  const voidKeys = useRef(new Map<string, string>());
  const { counterparty, state } = document;
  const issued = document.status === 'issued';
  const draft = document.status === 'draft';
  const paid = state === 'paid';
  const edit = editOf(document);

  // „КИ“, „ДИ“, „Фактура по нея“, the new document in the place of a void one: the draft is made at once and opens in its form.
  async function make(what: DraftFrom): Promise<void> {
    const key = keys.current.get(what) ?? crypto.randomUUID();
    keys.current.set(what, key);
    try {
      const made = await draftFrom.mutateAsync({ documentId: document.id, make: what, key });
      keys.current.delete(what);
      onEdit(made.id);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('sales.action.failed'));
    }
  }
  const making = draftFrom.isPending;

  // „Анулирай“ with its reason. For „Редактирай“ the new draft in its place is made right after, by a second request:
  // when that one fails the document stays void, and its „Редактирай“ makes the new one.
  async function makeVoid(reason: string): Promise<void> {
    const replace = asking === 'replace';
    const key = voidKeys.current.get(reason) ?? crypto.randomUUID();
    voidKeys.current.set(reason, key);
    try {
      await voidDocument.mutateAsync({ documentId: document.id, reason, key });
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('sales.void.failed'));
      return;
    }
    setAsking(null);
    if (replace) await make('replacement');
  }

  function startEdit(): void {
    if (edit === 'form') onEdit(document.id);
    else if (edit === 'replace') void make('replacement');
    else setAsking('replace');
  }

  function setPaid(next: boolean): void {
    payment.mutate(
      { documentId: document.id, paid: next },
      { onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.paymentFailed')) },
    );
  }

  return (
    <Frame
      document={document}
      onClose={onClose}
      onOpen={onOpen}
      actions={
        edit !== null && (
          <Button size="sm" variant="outline" disabled={making || asking !== null} aria-busy={edit === 'replace' && making} onClick={startEdit}>
            {t('sales.edit')}
          </Button>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        {/* „Чернова“ is beside the kind, above. */}
        {!draft && <StatusBadge {...salesStateBadge(state)} />}
        <span className="text-sm text-muted-foreground">
          {formatDate(document.issueDate)}
          {(draft || (issued && !paid)) && document.dueDate !== null && t('sales.panel.due', { date: formatDate(document.dueDate) })}
          {paid && document.paidOn !== null && t('sales.panel.paidOn', { date: formatDate(document.paidOn) })}
        </span>
      </div>
      {issued && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={paid ? 'secondary' : 'default'} disabled={payment.isPending} aria-busy={payment.isPending} onClick={() => setPaid(!paid)}>
            {t(paid ? 'sales.markUnpaid' : 'sales.markPaid')}
          </Button>
          <DocumentDownloads companyId={companyId} document={document} />
          {document.kind === 'invoice' && (
            <>
              {somethingLeft(document) && (
                <Button size="sm" variant="outline" aria-label={t('sales.action.creditNoteLabel')} disabled={making} onClick={() => void make('credit_note')}>
                  {t('sales.action.creditNote')}
                </Button>
              )}
              <Button size="sm" variant="outline" aria-label={t('sales.action.debitNoteLabel')} disabled={making} onClick={() => void make('debit_note')}>
                {t('sales.action.debitNote')}
              </Button>
            </>
          )}
          {document.kind === 'proforma' && somethingLeft(document) && (
            <Button size="sm" variant="outline" disabled={making} onClick={() => void make('invoice')}>
              {t('sales.action.invoiceByProforma')}
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-destructive" aria-expanded={asking === 'void'} disabled={asking === 'replace'} onClick={() => setAsking('void')}>
            {t('sales.action.void')}
          </Button>
        </div>
      )}
      {asking !== null && (
        <VoidForm key={asking} document={document} replace={asking === 'replace'} pending={voidDocument.isPending} onSubmit={(reason) => void makeVoid(reason)} onCancel={() => setAsking(null)} />
      )}
      {document.status === 'void' && (
        <div className="flex flex-wrap gap-2">
          <DocumentDownloads companyId={companyId} document={document} />
        </div>
      )}
      {balanceTextOf(document) !== null && <p className="text-sm wrap-break-word">{balanceTextOf(document)}</p>}
      {(issued || draft) && (
        <p className="text-sm text-muted-foreground wrap-break-word">
          {[
            t('invoices.summary.payment', { method: t(`invoices.payment.${document.paymentMethod}`) }),
            document.orderReference === null ? null : t('invoices.summary.order', { number: document.orderReference }),
          ]
            .filter((part) => part !== null)
            .join(t('sales.panel.separator'))}
        </p>
      )}
      {counterparty !== null && <Side side={counterparty} />}
      {/* A void number that fills a gap has no counterparty: it names the company whose number it is. */}
      {document.fillsGap && <Side label={t('sales.panel.issuer')} side={document.issuer} />}
      {document.fillsGap && <p className="text-sm wrap-break-word">{t('sales.panel.fillsGap')}</p>}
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
      {document.voidedOn !== null && (
        <p className="text-sm text-muted-foreground wrap-break-word">
          {document.voidedBy === null
            ? t('sales.panel.voided', { date: formatDate(document.voidedOn) })
            : t('sales.panel.voidedBy', { date: formatDate(document.voidedOn), name: document.voidedBy.name })}
        </p>
      )}
      {document.voidReason !== null && <p className="text-sm text-muted-foreground wrap-break-word">{t('sales.panel.voidReason', { reason: document.voidReason })}</p>}
      {document.note !== null && <p className="text-sm whitespace-pre-line wrap-break-word">{document.note}</p>}
      {document.related.length > 0 && <Related documents={document.related} onOpen={onOpen} />}
      {!draft && <ShowDocument companyId={companyId} document={document} title={titleOf(document)} />}
    </Frame>
  );
}

// A side of the document: its name and, in one line, its ЕИК, VAT number and address; `label` above it when the side
// is not the counterparty.
function Side({ label, side }: { readonly label?: string; readonly side: NonNullable<SalesDocument['counterparty']> }) {
  return (
    <div className="rounded-xl bg-secondary p-3 text-sm">
      {label !== undefined && <p className="text-xs text-muted-foreground">{label}</p>}
      <p className="font-semibold wrap-break-word">{side.name}</p>
      <p className="text-muted-foreground wrap-break-word">
        {[side.eik === null ? null : t('invoices.party.eik', { eik: side.eik }), side.vatNumber === null ? null : t('invoices.party.vat', { vatNumber: side.vatNumber }), side.address]
          .filter((part) => part !== null)
          .join(t('sales.panel.separator'))}
      </p>
    </div>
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

interface VoidFormProps {
  readonly document: SalesDocument;
  /** For „Редактирай“: a new document is made in the place of the void one. */
  readonly replace: boolean;
  readonly pending: boolean;
  readonly onSubmit: (reason: string) => void;
  readonly onCancel: () => void;
}

// „Анулирай“: it says first that the number stays taken for good and the document stays visible, and asks for the
// reason; without one the button is off. For „Редактирай“ of an issued document it says that the document will be
// made void and a new one with a new number made in its place.
function VoidForm({ document, replace, pending, onSubmit, onCancel }: VoidFormProps) {
  const [reason, setReason] = useState('');
  const typed = reason.trim();
  const title = t(replace ? 'sales.edit.title' : 'sales.void.title', { document: titleOf(document) });

  return (
    <div role="group" aria-label={title} className="flex flex-col gap-2 rounded-xl bg-destructive-soft p-3">
      <p className="text-sm font-semibold text-destructive wrap-break-word">{title}</p>
      <p className="text-xs text-muted-foreground">{t(replace ? 'sales.edit.warning' : 'sales.void.warning')}</p>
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
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="destructive" disabled={typed === '' || pending} aria-busy={pending} onClick={() => onSubmit(typed)}>
          {t(replace ? 'sales.edit.confirm' : 'sales.action.void')}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={onCancel}>
          {t('sales.void.cancel')}
        </Button>
      </div>
    </div>
  );
}
