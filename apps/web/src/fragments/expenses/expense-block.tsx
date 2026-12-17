import { useState } from 'react';
import { CircleAlert, FileText, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Skeleton } from '../../components/skeleton';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import { formatDate } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { ConfirmedExpense, PendingExpense } from '../../services/expenses';

type PageImage = NonNullable<PendingExpense['firstPage']>;

const REJECT_REASON = {
  not_invoice: 'expenses.reject.notInvoice',
  duplicate: 'expenses.reject.duplicate',
  not_ours: 'expenses.reject.notOurs',
  other: 'expenses.reject.other',
} as const;

/** Why an expense is rejected, in words: the name of the reason, and of „Друго“ the text the person wrote. */
export function rejectionText(rejection: NonNullable<ConfirmedExpense['rejection']>): string {
  return rejection.reason === 'other' && rejection.text !== null ? rejection.text : t(REJECT_REASON[rejection.reason]);
}

// A signed address is good for a few minutes and the list gives a new one with every read. The picture keeps the
// address it was first shown with, so a read of the list every 2 seconds does not load it again; a newer address
// takes its place only once the kept one has run out, or the picture did not load.
const SPARE_MS = 30_000;
const runsOut = (image: PageImage): number => Date.parse(image.expiresAt) - SPARE_MS;

function Thumbnail({ image }: { readonly image: PageImage | null }) {
  const [kept, setKept] = useState(image);
  const [failed, setFailed] = useState(false);
  if (image !== null && (kept === null || (image.url !== kept.url && (failed || runsOut(kept) < Date.now())))) {
    setKept(image);
    setFailed(false);
  }
  const box = 'pointer-events-none h-24 w-20 shrink-0 overflow-hidden rounded-xl border';
  if (kept === null || failed) {
    return (
      <span className={cn(box, 'flex items-center justify-center bg-chip')}>
        <FileText aria-hidden="true" className="size-6 text-muted-foreground" />
      </span>
    );
  }
  // The picture says nothing the block does not: the name of the file or what was read stands beside it.
  return <img src={kept.url} alt="" width={kept.width} height={kept.height} loading="lazy" onError={() => setFailed(true)} className={cn(box, 'bg-chip object-cover object-top')} />;
}

// How many errors and warnings an expense has: the number with a sign and, for a screen reader, the word.
function ProblemCounts({ errors, warnings }: { readonly errors: number; readonly warnings: number }) {
  if (errors === 0 && warnings === 0) return <span className="text-xs text-success">{t('expenses.noProblems')}</span>;
  return (
    <span className="flex items-center gap-2 text-xs font-semibold">
      {errors > 0 && (
        <span className="flex items-center gap-1 text-destructive">
          <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {errors}
          <span className="sr-only">{t('expenses.errorsWord', { n: errors })}</span>
        </span>
      )}
      {warnings > 0 && (
        <span className="flex items-center gap-1 text-warning">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {warnings}
          <span className="sr-only">{t('expenses.warningsWord', { n: warnings })}</span>
        </span>
      )}
    </span>
  );
}

interface ExpenseBlockProps {
  readonly expense: PendingExpense;
  /** The open expense, from the address. */
  readonly active: boolean;
  readonly onOpen: () => void;
}

// A block of „За проверка“ (the approved prototype, variant 4): the small picture of the first page and, once the scan
// is over, the supplier, the date, the number, the status, the counts of errors and warnings and the sum as printed.
// While the scan runs only the file is known: its name stands under a skeleton of the same lines. An expense the scan
// read no supplier of is named by its file.
export function ExpenseBlock({ expense, active, onOpen }: ExpenseBlockProps) {
  const scanning = expense.status === 'scanning';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-busy={scanning}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex w-full min-w-0 items-center gap-3 rounded-3xl bg-card p-3 text-left outline-none hover:inset-shadow-line-strong focus-visible:ring-2 focus-visible:ring-ring',
        active && 'ring-2 ring-primary',
      )}
    >
      <Thumbnail image={expense.firstPage} />
      {scanning ? (
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-3/5" />
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-primary" />
            <span className="truncate">{t('expenses.scanning', { name: expense.fileName })}</span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-4 w-16" />
          </span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-semibold">{expense.supplierName ?? expense.fileName}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t('expenses.dateAndNumber', { date: expense.issueDate === null ? '—' : formatDate(expense.issueDate), number: expense.number ?? '—' })}
          </span>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="warning" label={t('expenses.status.awaitingConfirmation')} />
              <ProblemCounts errors={expense.errorCount} warnings={expense.warningCount} />
            </span>
            <span className="font-semibold whitespace-nowrap tabular-nums">{expense.grossCents === null ? '—' : formatMoney(expense.grossCents, expense.currency)}</span>
          </span>
        </span>
      )}
    </button>
  );
}
