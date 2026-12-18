import { Fragment, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { EURO, EXPENSE_FILE_TYPES } from '@invoicely/shared';
import { Button } from '../../components/button';
import { monthTitle } from '../../components/calendar-names';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { cn } from '../../components/utils';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { ExpenseBlock, rejectionText } from '../../fragments/expenses/expense-block';
import { ExpenseDrawer } from '../../fragments/expenses/expense-drawer';
import { PhoneUpload } from '../../fragments/expenses/phone-upload';
import { uploadExpenses, type UploadOutcome } from '../../fragments/expenses/upload-expenses';
import { salesKindMark } from '../../fragments/invoices/invoice-values';
import { ApiError } from '../../helpers/api-error';
import { formatDate } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { refreshPendingExpenses, uploadExpenseFile, useConfirmedExpenses, usePendingExpenses, type ConfirmedExpense } from '../../services/expenses';

interface ExpensesScreenProps {
  readonly companyId: string;
  /** The open expense, from the address (`?expense=`); null for none. */
  readonly expenseId: string | null;
  readonly onOpen: (expenseId: string) => void;
  /** The drawer of the open expense is closed: the address names none. */
  readonly onClose: () => void;
}

const ACCEPT = EXPENSE_FILE_TYPES.join(',');
// A drag of files, not of a text or a link of the page.
const carriesFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true;

// The page „Разходи“ of a company at /c/$companyId/expenses (the approved prototype, variant 4): „За проверка“, a
// block for every expense that is being scanned or awaits a confirmation, the newest upload first. A PDF, a JPG or a
// PNG comes in with „Качи документи“ (on a narrow screen „Снимай фактура“ and „Качи PDF или снимка“, PhoneUpload) or
// dropped anywhere on the page; each file is its own request, so one refused
// file (with its reason in a notice) does not stop the others. A file the company already has an expense of opens that
// expense and adds nothing. While a file is being scanned the list is read again every 2 seconds. The usual states of
// a screen; 403 is only "Нямаш достъп до тази фирма". A block opens its expense in the drawer; the open expense is in
// the address. Under the blocks, „Потвърдени“: the table of the confirmed expenses by months.
export function ExpensesScreen({ companyId, expenseId, onOpen, onClose }: ExpensesScreenProps) {
  const cache = useQueryClient();
  const pending = usePendingExpenses(companyId);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState(0);

  // The screen holds the newest of these in a ref, so the listeners of the page are set once.
  const take = useRef<(files: readonly File[]) => Promise<readonly UploadOutcome[]>>(() => Promise.resolve([]));
  take.current = (files) => {
    if (files.length === 0) return Promise.resolve([]);
    const heard = (outcome: UploadOutcome) => {
      if (outcome.kind === 'refused') {
        toast.error(t('expenses.fileRefused', { name: outcome.file.name }), { description: outcome.reason });
        return;
      }
      void refreshPendingExpenses(cache, companyId);
      if (outcome.kind === 'known') {
        toast(t('expenses.alreadyUploaded', { name: outcome.file.name }));
        onOpen(outcome.expenseId);
      }
    };
    setUploading((n) => n + files.length);
    return uploadExpenses(files, (file, key) => uploadExpenseFile(companyId, file, key), heard).finally(() => setUploading((n) => n - files.length));
  };

  // A file dropped anywhere on the page, the sidebar too, is an upload; without this the browser would open it.
  useEffect(() => {
    let depth = 0;
    const enter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const move = (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    const leave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setOver(false);
      void take.current(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', move);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', move);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  if (isNoAccess(pending.error)) return <CompanyNoAccess />;

  const onChoice = (event: ChangeEvent<HTMLInputElement>) => {
    void take.current(Array.from(event.target.files ?? []));
    // The same file can be chosen again.
    event.target.value = '';
  };
  const choose = () => input.current?.click();
  const items = pending.data?.items;
  const waiting = items?.filter((item) => item.status === 'awaiting_confirmation').length;

  return (
    <section className="flex flex-col gap-stack" aria-busy={uploading > 0}>
      <PageHeader
        title={t('expenses.title')}
        description={waiting === undefined ? undefined : waiting === 0 ? t('expenses.noneWaiting') : t('expenses.waiting', { n: waiting })}
        actions={
          <Button type="button" className="max-md:hidden" onClick={choose}>
            <Upload aria-hidden="true" />
            {t('expenses.upload')}
          </Button>
        }
      />
      <PhoneUpload onChooseFile={choose} onFiles={(files) => take.current(files)} />
      <input ref={input} type="file" multiple accept={ACCEPT} tabIndex={-1} className="hidden" aria-label={t('expenses.upload')} onChange={onChoice} />
      {uploading > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('expenses.uploading', { n: uploading })}
        </p>
      )}
      {items === undefined ? (
        pending.isError ? (
          <PageState
            kind="error"
            title={pending.error instanceof ApiError ? pending.error.message : t('expenses.loadFailed')}
            onRetry={() => void pending.refetch()}
          />
        ) : (
          <PageState kind="loading" />
        )
      ) : (
        <>
          <h2 className="font-display text-xl font-bold">{t('expenses.toReview', { n: waiting ?? 0 })}</h2>
          <div className={cn('flex flex-col gap-3 rounded-3xl', over && 'outline-2 outline-offset-4 outline-primary outline-dashed')}>
            {items.length === 0 ? (
              <div className="rounded-3xl bg-card p-6 text-center text-sm text-muted-foreground">
                <p>{t('expenses.nothingToReview')}</p>
                <p className="mt-1">{t('expenses.emptyHint')}</p>
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((expense) => (
                  <li key={expense.id} className="min-w-0">
                    <ExpenseBlock expense={expense} active={expense.id === expenseId} onOpen={() => onOpen(expense.id)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-center text-xs text-muted-foreground max-md:hidden">{t('expenses.dropHint')}</p>
          <ConfirmedExpenses companyId={companyId} expenseId={expenseId} onOpen={onOpen} />
        </>
      )}
      <ExpenseDrawer companyId={companyId} expenseId={expenseId} onClose={onClose} onOpen={onOpen} />
    </section>
  );
}

// "2026-12" as „декември 2026“.
function monthName(month: string): string {
  return monthTitle(Number.parseInt(month.slice(0, 4), 10), Number.parseInt(month.slice(5, 7), 10));
}

const COLUMNS = 5;

// „Потвърдени“: the table of the confirmed and the rejected expenses of the company by months of the date of issue, the
// newest first, as the register of the sales. In the head of a month stands the sum of what was confirmed in it, in
// euro; it comes from the api, so it is right before all rows of the month are loaded, and a rejected expense is not
// in it. The older months load when the end of the
// table comes near the screen. A row opens its expense in the drawer, only to be read. Where the table is narrow (a
// phone) the date, the number and the status stand under the supplier.
function ConfirmedExpenses({ companyId, expenseId, onOpen }: { readonly companyId: string; readonly expenseId: string | null; readonly onOpen: (expenseId: string) => void }) {
  const table = useConfirmedExpenses(companyId);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = table;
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

  const rows = table.data?.pages.flatMap((page) => page.items);
  // Each page carries the months of its rows, each with the sum of the whole month, also of the rows not loaded yet.
  const sums = new Map(table.data?.pages.flatMap((page) => page.months.map((month) => [month.month, month.confirmedEurCents] as const)));

  let body;
  if (rows === undefined) {
    body = table.isError ? (
      <PageState kind="error" title={table.error instanceof ApiError ? table.error.message : t('expenses.loadFailed')} onRetry={() => void table.refetch()} />
    ) : (
      <PageState kind="loading" />
    );
  } else if (rows.length === 0) {
    body = <p className="rounded-3xl bg-card p-6 text-center text-sm text-muted-foreground">{t('expenses.confirmed.empty')}</p>;
  } else {
    body = (
      <div className="overflow-hidden rounded-3xl bg-card">
        <table aria-label={t('expenses.confirmed.title')} className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="px-4 py-2.5 font-medium @max-2xl:hidden">
                {t('expenses.column.number')}
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium @max-2xl:hidden">
                {t('expenses.column.date')}
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium @max-2xl:pl-3">
                {t('expenses.column.supplier')}
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium @max-2xl:hidden">
                {t('expenses.column.status')}
              </th>
              <th scope="col" className="py-2.5 pr-3 text-right font-medium @2xl:pr-4">
                {t('expenses.column.total')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, at) => {
              const { month } = row;
              return (
                <Fragment key={row.id}>
                  {month !== rows[at - 1]?.month && (
                    <tr className="bg-secondary">
                      <th scope="rowgroup" colSpan={COLUMNS} className="px-3 py-1.5 text-xs font-semibold text-muted-foreground @2xl:px-4">
                        <span className="flex flex-wrap justify-between gap-x-3">
                          <span className="tracking-label uppercase">{monthName(month)}</span>
                          <span className="tabular-nums">{t('expenses.confirmed.monthSum', { sum: formatMoney(sums.get(month) ?? 0, EURO) })}</span>
                        </span>
                      </th>
                    </tr>
                  )}
                  <ConfirmedRow row={row} active={row.id === expenseId} onOpen={() => onOpen(row.id)} />
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <h2 className="font-display text-xl font-bold">{t('expenses.confirmed.title')}</h2>
      {body}
      <div ref={end} aria-hidden="true" />
    </div>
  );
}

// An expense of the table: a click or Enter opens it. The sum is in the currency of the document, of a credit note
// with a minus. A rejected one has the badge „Отхвърлен“ with its reason and its sum struck through: it is in no sum.
// What was not read of it (a receipt has no number) is a dash, and without a supplier it is named by its file.
function ConfirmedRow({ row, active, onOpen }: { readonly row: ConfirmedExpense; readonly active: boolean; readonly onOpen: () => void }) {
  // A rejected expense may have no kind: nobody read or chose it.
  const mark = row.kind === null ? null : salesKindMark(row.kind);
  const rejected = row.rejection !== null;
  const badge = <StatusBadge tone={rejected ? 'neutral' : 'success'} label={t(rejected ? 'expenses.status.rejected' : 'expenses.status.confirmed')} />;
  const reason = row.rejection === null ? null : rejectionText(row.rejection);
  const none = t('expenses.noValue');
  const date = row.issueDate === null ? none : formatDate(row.issueDate);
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
      )}
      onClick={onOpen}
      onKeyDown={onKeyDown}
    >
      <td className="max-w-40 px-4 py-2.5 tabular-nums @max-2xl:hidden">
        <span className="block truncate">
          {row.number ?? none}
          {mark !== null && <span className="ml-1.5 text-xs text-muted-foreground">{mark}</span>}
        </span>
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums @max-2xl:hidden">{date}</td>
      <td className="max-w-0 py-2.5 pr-3 font-medium @max-2xl:w-full @max-2xl:pl-3 @2xl:max-w-56">
        <span className="block truncate">{row.supplierName === '' ? row.fileName : row.supplierName}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-normal text-muted-foreground @2xl:hidden">
          <span className="min-w-0 wrap-break-word">
            {t('expenses.dateAndNumber', { date, number: row.number ?? none })}
            {mark !== null && ` · ${mark}`}
          </span>
          {badge}
          {reason !== null && <span className="min-w-0 wrap-break-word">{reason}</span>}
        </span>
      </td>
      <td className="max-w-48 py-2.5 pr-3 @max-2xl:hidden">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {badge}
          {reason !== null && <span className="min-w-0 text-xs wrap-break-word text-muted-foreground">{reason}</span>}
        </span>
      </td>
      <td className={cn('py-2.5 pr-3 text-right font-semibold whitespace-nowrap tabular-nums @2xl:pr-4', rejected && 'font-normal text-muted-foreground line-through')}>
        {row.grossCents === null ? none : formatMoney(row.grossCents, row.currency)}
        {/* In another currency, the euro the sum of the month counts, under it. */}
        {row.currency !== 'EUR' && row.grossEurCents !== null && <span className="block text-xs font-normal text-muted-foreground">{formatMoney(row.grossEurCents, 'EUR')}</span>}
      </td>
    </tr>
  );
}
