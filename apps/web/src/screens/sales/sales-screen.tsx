import { Fragment, useEffect, useRef, type KeyboardEvent } from 'react';
import { Check, Plus } from 'lucide-react';
import { EURO } from '@invoicely/shared';
import { Button } from '../../components/button';
import { monthTitle } from '../../components/calendar-names';
import { FilterChip } from '../../components/filter-chip';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { SearchField } from '../../components/search-field';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { cn } from '../../components/utils';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { companyLine } from '../../fragments/company/company-line';
import { salesKindMark, salesStateBadge, shortNumber } from '../../fragments/invoices/invoice-values';
import { SalesDocumentPanel } from '../../fragments/invoices/sales-document-panel';
import { ApiError } from '../../helpers/api-error';
import { formatDate } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { useCompany } from '../../services/companies';
import { useIntent } from '../../services/use-intent';
import { ListSalesDocumentsKind, ListSalesDocumentsState } from '../../services/generated/model';
import {
  useNewDocument,
  useSalesRegister,
  useSetPayment,
  useVoidNumber,
  type NewDocumentKind,
  type SalesRegisterDocument,
  type SalesRegisterFilters,
  type SalesRegisterGap,
  type SalesRegisterRow,
} from '../../services/sales-documents';

interface SalesScreenProps {
  readonly companyId: string;
  /** The filters, kept in the address, so they survive a reload. */
  readonly filters: SalesRegisterFilters;
  readonly onFilters: (filters: SalesRegisterFilters) => void;
  /** The open document, from the address; null for none. */
  readonly documentId: string | null;
  /** The open document is in its form, not in the panel; from the address. */
  readonly editing: boolean;
  /** A document opens in the panel; null closes the panel. */
  readonly onOpen: (documentId: string | null) => void;
  /** A draft opens in its form. */
  readonly onEdit: (documentId: string) => void;
  /** The form is left: for the panel of the document, or for the register alone (null). */
  readonly onEditClosed: (documentId: string | null) => void;
}

const KINDS = Object.values(ListSalesDocumentsKind);
const STATES = Object.values(ListSalesDocumentsState);
const COLUMNS = 6;

// The month a row stands under: a document under the month of its date, a gap under the month of the document right
// below it (its number would have been issued there), the last gap under the one above.
function monthsOf(rows: readonly SalesRegisterRow[]): readonly string[] {
  const months: string[] = [];
  let below = '';
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row?.type === 'document') below = row.issueDate.slice(0, 7);
    months[i] = below;
  }
  return months;
}

// "2026-12" as „декември 2026“.
function monthName(month: string): string {
  return monthTitle(Number.parseInt(month.slice(0, 4), 10), Number.parseInt(month.slice(5, 7), 10));
}

// The page „Фактури за продажба“ of a company at /c/$companyId/sales (the approved prototype, variant 3): the register
// of its sales documents by months, the newest first, each month with the sum of what was issued in it in euro, the
// gaps of the numbering as rows in their place, „Платена“ right in the row, the search and the filters by kind and by
// state. The rows, their states and the sums come ready from the api. Every document opens from its row in the panel
// beside the list (from 1280px; on a narrower screen in the place of the list), which only shows it. A draft is
// changed in its form, which takes the place of the header, the list and the panel: „Фактура“ and „Проформа“ make a
// draft at once and open it there. The usual states of a screen; 403 is only "Нямаш достъп до тази фирма".
export function SalesScreen({ companyId, filters, onFilters, documentId, editing, onOpen, onEdit, onEditClosed }: SalesScreenProps) {
  const company = useCompany(companyId);
  const register = useSalesRegister(companyId, filters);
  const payment = useSetPayment(companyId);
  const voidNumber = useVoidNumber(companyId);
  const newDocument = useNewDocument(companyId);
  // One Idempotency-Key for a click on „Фактура“ or „Проформа“: a second click before the answer makes no second draft.
  const newIntent = useIntent();
  // One Idempotency-Key for a number: a second click on the same gap makes no second document.
  const voidKeys = useRef(new Map<string, string>());
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = register;

  // The older months load when the end of the list comes near the screen.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mark = end.current;
    if (mark === null || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '600px' },
    );
    observer.observe(mark);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (isNoAccess(company.error) || isNoAccess(register.error)) return <CompanyNoAccess />;

  const first = register.data?.pages[0];
  const rows = register.data?.pages.flatMap((page) => page.items);
  // Each page carries the months of its rows, each with the sum of the whole month, also of the rows not loaded yet.
  const sums = new Map(register.data?.pages.flatMap((page) => page.months.map((month) => [month.month, month.issuedEurCents] as const)));
  const months = monthsOf(rows ?? []);
  const panelOpen = documentId !== null;

  // „Фактура“ and „Проформа“: a draft is made at once, with the next number of its sequence, and opens in its form.
  function add(kind: NewDocumentKind): void {
    newDocument.mutate(
      { kind, key: `${newIntent.key}-${kind}` },
      {
        onSuccess: (draft) => {
          newIntent.complete();
          onEdit(draft.id);
        },
        onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.newInvoiceFailed')),
      },
    );
  }
  const adding = (kind: NewDocumentKind): boolean => newDocument.isPending && newDocument.variables.kind === kind;
  // „Фактура“ above the register; „Нова фактура“ where there are no documents yet.
  const invoiceButton = (label: string) => (
    <Button type="button" disabled={newDocument.isPending} aria-busy={adding('invoice')} onClick={() => add('invoice')}>
      <Plus aria-hidden="true" />
      {label}
    </Button>
  );
  const newButtons = (
    <>
      <Button type="button" variant="outline" disabled={newDocument.isPending} aria-busy={adding('proforma')} onClick={() => add('proforma')}>
        <Plus aria-hidden="true" />
        {t('sales.newProforma')}
      </Button>
      {invoiceButton(t('sales.newInvoice'))}
    </>
  );

  function markPaid(row: SalesRegisterDocument): void {
    payment.mutate(
      { documentId: row.id, paid: true },
      { onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.paymentFailed')) },
    );
  }

  function fillGap(gap: SalesRegisterGap): void {
    const key = voidKeys.current.get(gap.from) ?? crypto.randomUUID();
    voidKeys.current.set(gap.from, key);
    voidNumber.mutate(
      { number: gap.from, key },
      { onError: (error) => toast.error(error instanceof ApiError ? error.message : t('sales.voidNumberFailed')) },
    );
  }

  let list;
  if (register.isError && rows === undefined) {
    list = <PageState kind="error" title={t('dataTable.loadError')} onRetry={() => void register.refetch()} />;
  } else if (rows === undefined || first === undefined) {
    list = <PageState kind="loading" />;
  } else if (first.documentCount === 0) {
    list = (
      <PageState
        kind="empty"
        title={t('sales.empty')}
        action={invoiceButton(t('sales.emptyNewInvoice'))}
      />
    );
  } else {
    list = (
      <>
        <div className="flex flex-col gap-3 rounded-3xl bg-card p-3">
          <SearchField
            label={t('sales.search')}
            clearLabel={t('sales.clearSearch')}
            defaultValue={filters.q}
            onSearch={(text) => onFilters({ ...filters, q: text.trim() })}
          />
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            <div role="group" aria-label={t('sales.filter.kind')} className="flex flex-wrap gap-1.5">
              {KINDS.map((kind) => (
                <FilterChip key={kind} pressed={filters.kind === kind} onClick={() => onFilters({ ...filters, kind: filters.kind === kind ? '' : kind })}>
                  {t(`sales.filter.kind.${kind}`)}
                </FilterChip>
              ))}
            </div>
            <div role="group" aria-label={t('sales.filter.state')} className="flex flex-wrap gap-1.5">
              {STATES.map((state) => (
                <FilterChip key={state} pressed={filters.state === state} onClick={() => onFilters({ ...filters, state: filters.state === state ? '' : state })}>
                  {t(`sales.filter.state.${state}`)}
                </FilterChip>
              ))}
            </div>
          </div>
        </div>
        {rows.length === 0 ? (
          <PageState kind="empty" title={t('sales.noMatch')} />
        ) : (
          <div className="overflow-hidden rounded-3xl bg-card">
            <div className="relative overflow-x-auto">
              <table aria-label={t('sales.documents')} className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th scope="col" className="px-3 py-2.5 font-medium @2xl:px-4">
                      {t('sales.column.number')}
                    </th>
                    <th scope="col" className="py-2.5 pr-3 font-medium @max-2xl:hidden">
                      {t('sales.column.date')}
                    </th>
                    <th scope="col" className="py-2.5 pr-3 font-medium">
                      {t('sales.column.counterparty')}
                    </th>
                    <th scope="col" className="py-2.5 pr-3 font-medium @max-2xl:hidden">
                      {t('sales.column.state')}
                    </th>
                    <th scope="col" className="py-2.5 pr-3 text-right font-medium">
                      {t('sales.column.sum')}
                    </th>
                    <th scope="col" className="px-4 py-2.5 @max-2xl:hidden">
                      <span className="sr-only">{t('sales.column.payment')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => {
                    const month = months[i] ?? '';
                    return (
                      <Fragment key={row.type === 'document' ? row.id : `gap-${row.from}`}>
                        {month !== '' && month !== months[i - 1] && (
                          <tr className="bg-secondary">
                            <th scope="rowgroup" colSpan={COLUMNS} className="px-3 py-1.5 text-xs font-semibold text-muted-foreground @2xl:px-4">
                              <span className="flex justify-between gap-3">
                                <span className="tracking-label uppercase">{monthName(month)}</span>
                                <span className="tabular-nums">{t('sales.monthIssued', { sum: formatMoney(sums.get(month) ?? 0, EURO) })}</span>
                              </span>
                            </th>
                          </tr>
                        )}
                        {row.type === 'gap' ? (
                          <GapRow gap={row} pending={voidNumber.isPending} onVoid={() => fillGap(row)} />
                        ) : (
                          <DocumentRow
                            row={row}
                            active={row.id === documentId}
                            paying={payment.isPending && payment.variables.documentId === row.id}
                            onOpen={() => onOpen(row.id)}
                            onPaid={() => markPaid(row)}
                          />
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <div ref={end} aria-hidden="true" />
      </>
    );
  }

  // The panel is made anew when the document goes between its view and its form: each waits for what the other sent.
  const panel = documentId !== null && (
    <SalesDocumentPanel
      key={`${documentId}-${editing ? 'form' : 'view'}`}
      companyId={companyId}
      documentId={documentId}
      editing={editing}
      onClose={() => onOpen(null)}
      onOpen={onOpen}
      onEdit={onEdit}
      onEditClosed={onEditClosed}
    />
  );
  if (editing && documentId !== null) return <section className="mx-auto w-full max-w-3xl min-w-0">{panel}</section>;

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader
        className={cn(panelOpen && 'max-xl:hidden')}
        title={t('sales.title')}
        description={companyLine(company.data)}
        actions={newButtons}
      />
      <div className="flex items-start gap-4">
        <div className={cn('@container flex min-w-0 flex-1 flex-col gap-3', panelOpen && 'max-xl:hidden')}>{list}</div>
        {documentId !== null && <aside className="w-full min-w-0 xl:sticky xl:top-0 xl:max-h-dvh xl:w-136 xl:shrink-0 xl:overflow-y-auto">{panel}</aside>}
      </div>
    </section>
  );
}

interface DocumentRowProps {
  readonly row: SalesRegisterDocument;
  /** The document is the one open in the panel. */
  readonly active: boolean;
  readonly paying: boolean;
  readonly onOpen: () => void;
  readonly onPaid: () => void;
}

// A document of the register: a click or Enter opens it. Where the list is narrow (a phone, or the panel beside it
// on a small desktop: under 42rem of the list itself) the date and the state stand under the counterparty, and
// „Платена“ is in the panel.
function DocumentRow({ row, active, paying, onOpen, onPaid }: DocumentRowProps) {
  const mark = salesKindMark(row.kind);
  const voided = row.state === 'voided';
  const unpaid = row.state === 'unpaid' || row.state === 'overdue';
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <tr
      tabIndex={0}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'cursor-pointer border-b outline-none last:border-0 hover:bg-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        active && 'bg-primary-soft hover:bg-primary-soft',
        voided && 'text-muted-foreground',
      )}
      onClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums @2xl:px-4">
        {shortNumber(row.number)}
        {mark !== null && <span className="ml-1.5 text-xs text-muted-foreground">{mark}</span>}
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums @max-2xl:hidden">{formatDate(row.issueDate)}</td>
      <td className="max-w-36 py-2.5 pr-3 font-medium @2xl:max-w-56">
        <span className="block truncate">{row.counterpartyName ?? t('sales.noCounterparty')}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground @2xl:hidden">
          {formatDate(row.issueDate)} <StatusBadge {...salesStateBadge(row.state)} />
        </span>
      </td>
      <td className="py-2.5 pr-3 @max-2xl:hidden">
        <StatusBadge {...salesStateBadge(row.state)} />
      </td>
      <td className={cn('py-2.5 pr-3 text-right font-semibold whitespace-nowrap tabular-nums', voided && 'line-through')}>{formatMoney(row.grossCents, row.currency)}</td>
      <td className="px-4 py-2.5 text-right @max-2xl:hidden">
        {unpaid && (
          <Button
            size="sm"
            variant={row.state === 'overdue' ? 'default' : 'outline'}
            disabled={paying}
            aria-busy={paying}
            onClick={(event) => {
              event.stopPropagation();
              onPaid();
            }}
          >
            <Check aria-hidden="true" />
            {t('sales.markPaid')}
          </Button>
        )}
      </td>
    </tr>
  );
}

// A gap of the numbering in its place among the documents: one missing number with „Анулирай номера“, which fills it
// with a void document. A long run of missing numbers is one row without the button.
function GapRow({ gap, pending, onVoid }: { readonly gap: SalesRegisterGap; readonly pending: boolean; readonly onVoid: () => void }) {
  const one = gap.from === gap.to;
  return (
    <tr className="border-b bg-warning-soft text-warning last:border-0">
      <td className="px-3 py-2 align-top whitespace-nowrap tabular-nums @2xl:px-4">
        {one ? shortNumber(gap.from) : t('sales.gapNumbers', { from: shortNumber(gap.from), to: shortNumber(gap.to) })}
      </td>
      <td colSpan={COLUMNS - 1} className="py-2 pr-3 @2xl:pr-4">
        <span className="flex flex-wrap items-center justify-between gap-2">
          {t(one ? 'sales.gap' : 'sales.gapRange')}
          {one && (
            <Button size="sm" variant="outline" disabled={pending} aria-busy={pending} onClick={onVoid}>
              {t('sales.voidNumber')}
            </Button>
          )}
        </span>
      </td>
    </tr>
  );
}
