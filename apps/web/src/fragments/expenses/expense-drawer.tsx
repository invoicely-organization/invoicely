import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, RotateCw } from 'lucide-react';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { PageState } from '../../components/page-state';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { Skeleton } from '../../components/skeleton';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import { ApiError } from '../../helpers/api-error';
import { todaySofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import { refreshPendingExpenses, useExpense, useExpenseTreatments, type Expense } from '../../services/expenses';
import { ExpenseFormFields, confirmBlock } from './expense-form';
import { ExpensePages } from './expense-pages';
import { useExpenseForm } from './use-expense-form';

interface ExpenseDrawerProps {
  readonly companyId: string;
  /** The open expense, from the address; null: the drawer is closed. */
  readonly expenseId: string | null;
  readonly onClose: () => void;
  readonly onOpen: (expenseId: string) => void;
}

// The drawer of an expense (the approved prototype, variant 4): the wide side panel, on a phone the whole screen. On
// the left the pages of the document, on the right the form; on a phone the page is a strip above the form, which a
// touch makes taller. Below, always in sight, the actions.
export function ExpenseDrawer({ companyId, expenseId, onClose, onOpen }: ExpenseDrawerProps) {
  return (
    <Sheet open={expenseId !== null} onOpenChange={(open) => !open && onClose()}>
      {expenseId !== null && (
        <SheetContent className="w-sheet-wide gap-0 overflow-hidden p-0 max-md:rounded-none" onOpenAutoFocus={(event) => event.preventDefault()}>
          <OpenExpense key={expenseId} companyId={companyId} expenseId={expenseId} onOpen={onOpen} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function OpenExpense({ companyId, expenseId, onOpen }: { readonly companyId: string; readonly expenseId: string; readonly onOpen: (expenseId: string) => void }) {
  const expense = useExpense(companyId, expenseId);
  if (expense.data === undefined) {
    return (
      <>
        <SheetHeader className="p-4 md:p-6">
          <SheetTitle className="text-xl">{t('expenses.drawer.title')}</SheetTitle>
          <SheetDescription className="sr-only">{t('expenses.drawer.description')}</SheetDescription>
        </SheetHeader>
        {expense.isError ? (
          <PageState kind="error" title={expense.error instanceof ApiError ? expense.error.message : t('expenses.loadFailed')} onRetry={() => void expense.refetch()} />
        ) : (
          <PageState kind="loading" />
        )}
      </>
    );
  }
  if (expense.data.status === 'awaiting_confirmation') return <Awaiting key={expense.data.status} companyId={companyId} expense={expense.data} onOpen={onOpen} />;
  return <NotAwaiting companyId={companyId} expense={expense.data} />;
}

function Header({ expense, title }: { readonly expense: Expense; readonly title: string }) {
  return (
    <SheetHeader className="p-4 pb-3 md:p-6 md:pb-4">
      <SheetTitle className="text-xl wrap-break-word">{title}</SheetTitle>
      <SheetDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 wrap-break-word">{expense.fileName}</span>
        {expense.status !== 'scanning' && <StatusBadge tone="warning" label={t(STATUS[expense.status])} />}
      </SheetDescription>
    </SheetHeader>
  );
}

const STATUS = {
  awaiting_confirmation: 'expenses.status.awaitingConfirmation',
  confirmed: 'expenses.status.confirmed',
  rejected: 'expenses.status.rejected',
} as const;

// The two columns of the drawer: the pages and the form, which scrolls alone. On a phone the page is a strip above the
// form and the two scroll together, so the form has the whole screen once the strip is passed.
function Columns({ companyId, expense, children }: { readonly companyId: string; readonly expense: Expense; readonly children: React.ReactNode }) {
  const [tall, setTall] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col max-md:overflow-y-auto md:flex-row md:gap-6 md:px-6">
      <div className="flex shrink-0 flex-col gap-1 px-4 pb-2 md:hidden">
        <ExpensePages companyId={companyId} expense={expense} className={tall ? 'h-112' : 'h-64'} />
        <Button type="button" variant="ghost" size="sm" className="self-center" aria-expanded={tall} onClick={() => setTall(!tall)}>
          {tall ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          {t(tall ? 'expenses.drawer.smallerPage' : 'expenses.drawer.largerPage')}
        </Button>
      </div>
      <ExpensePages companyId={companyId} expense={expense} className="w-1/2 shrink-0 pb-4 max-md:hidden" />
      <div className="flex min-w-0 flex-col gap-5 px-4 pb-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-1">{children}</div>
    </div>
  );
}

// An expense that awaits a confirmation: the form, kept as it is typed, and the actions. „Сканирай наново“, „Отхвърли“
// and „Потвърди“ are in sight but not at work yet: next to „Потвърди“ stands what stops it.
function Awaiting({ companyId, expense, onOpen }: { readonly companyId: string; readonly expense: Expense; readonly onOpen: (expenseId: string) => void }) {
  const cache = useQueryClient();
  const form = useExpenseForm(companyId, expense, () => void refreshPendingExpenses(cache, companyId));
  const treatments = useExpenseTreatments(companyId, todaySofia());
  const block = confirmBlock(form.saved);
  return (
    <>
      <Header expense={form.saved} title={form.values.supplierName ?? t('expenses.drawer.title')} />
      <Columns companyId={companyId} expense={form.saved}>
        <ExpenseFormFields form={form} treatments={treatments.data?.items ?? []} onOpenExpense={onOpen} />
      </Columns>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 md:px-6">
        <span role="status" className={cn('mr-auto min-w-0 text-sm', block === null ? 'text-muted-foreground' : 'text-destructive')}>
          {block ?? (form.saving ? t('expenses.drawer.saving') : t('expenses.drawer.saved'))}
        </span>
        <Button type="button" variant="ghost" size="icon" aria-label={t('expenses.drawer.rescan')} title={t('expenses.drawer.rescan')} disabled>
          <RotateCw aria-hidden="true" />
        </Button>
        <Button type="button" variant="outline" disabled>
          {t('expenses.drawer.reject')}
        </Button>
        <Button type="button" disabled>
          {t('expenses.drawer.confirm')}
        </Button>
      </div>
    </>
  );
}

// While the scan runs: the page and a skeleton of the form. The drawer may be closed: the expense stays and fills.
function NotAwaiting({ companyId, expense }: { readonly companyId: string; readonly expense: Expense }) {
  const scanning = expense.status === 'scanning';
  return (
    <>
      <Header expense={expense} title={scanning ? t('expenses.drawer.scanningTitle') : (expense.supplierName ?? t('expenses.drawer.title'))} />
      <Columns companyId={companyId} expense={expense}>
        {scanning ? (
          <>
            <AiLine>{t('expenses.drawer.scanningLine')}</AiLine>
            {[0, 1, 2].map((group) => (
              <div key={group} aria-hidden="true" className="flex flex-col gap-3">
                <Skeleton className="h-3 w-24" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {[0, 1, 2, 3].map((field) => (
                    <div key={field} className="flex flex-col gap-1.5">
                      <Skeleton className="h-3 w-20" />
                      <Skeleton className="h-10 rounded-md" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t('expenses.drawer.notAwaiting')}</p>
        )}
      </Columns>
    </>
  );
}
