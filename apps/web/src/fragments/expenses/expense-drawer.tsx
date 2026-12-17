import { useCallback, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RotateCw, Trash2 } from 'lucide-react';
import { EXPENSE_REJECT_REASONS, EXPENSE_REJECT_TEXT_MAX, type ExpenseRejectReason } from '@invoicely/shared';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { DialogActions } from '../../components/dialog-actions';
import { FileViewer } from '../../components/file-viewer';
import { FormField } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/modal';
import { PageState } from '../../components/page-state';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { Skeleton } from '../../components/skeleton';
import { StatusBadge } from '../../components/status-badge';
import { toast } from '../../components/toast';
import { useRunOnce } from '../../components/use-run-once';
import { cn } from '../../components/utils';
import { ApiError } from '../../helpers/api-error';
import { todaySofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import {
  deleteExpense,
  expenseKeys,
  moveExpense,
  readExpense,
  refreshPendingExpenses,
  rejectExpense,
  reopenExpense,
  rescanExpense,
  useExpense,
  useExpenseTreatments,
  type Expense,
  type ExpenseRejection,
} from '../../services/expenses';
import { rejectionText } from './expense-block';
import { ExpenseFormFields, confirmBlock } from './expense-form';
import { useExpenseForm, valuesOf } from './use-expense-form';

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
          <OpenExpense key={expenseId} companyId={companyId} expenseId={expenseId} onOpen={onOpen} onClose={onClose} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function OpenExpense({ companyId, expenseId, onOpen, onClose }: { readonly companyId: string; readonly expenseId: string; readonly onOpen: (expenseId: string) => void; readonly onClose: () => void }) {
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
  if (expense.data.status === 'awaiting_confirmation') return <Awaiting key={expense.data.status} companyId={companyId} expense={expense.data} onOpen={onOpen} onClose={onClose} />;
  return <NotAwaiting companyId={companyId} expense={expense.data} onOpen={onOpen} onClose={onClose} />;
}

function Header({ expense, title }: { readonly expense: Expense; readonly title: string }) {
  return (
    <SheetHeader className="p-4 pb-3 md:p-6 md:pb-4">
      <SheetTitle className="text-xl wrap-break-word">{title}</SheetTitle>
      <SheetDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 wrap-break-word">{expense.fileName}</span>
        {expense.status !== 'scanning' && <StatusBadge tone={TONE[expense.status]} label={t(STATUS[expense.status])} />}
      </SheetDescription>
    </SheetHeader>
  );
}

const TONE = { awaiting_confirmation: 'warning', confirmed: 'success', rejected: 'neutral' } as const;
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

const failureText = (error: unknown): string => (error instanceof ApiError ? error.message : t('form.actionFailed'));

// An expense that awaits a confirmation: the form, kept as it is typed, and the actions. „Потвърди“ is stopped while an
// error is flagged, with what stops it said next to it; the warnings do not stop it. After the confirmation the drawer
// closes and the expense is a row of the table. „Сканирай наново“ has the AI read the file again: the form gives way to
// the scan and comes back filled. „Отхвърли“ asks why. An expense that was never confirmed can be deleted, and moved
// to the other company of the person its document names as the recipient. Each of them sends what is typed first.
function Awaiting({ companyId, expense, onOpen, onClose }: { readonly companyId: string; readonly expense: Expense; readonly onOpen: (expenseId: string) => void; readonly onClose: () => void }) {
  const cache = useQueryClient();
  const form = useExpenseForm(companyId, expense, () => void refreshPendingExpenses(cache, companyId));
  const treatments = useExpenseTreatments(companyId, todaySofia());
  const block = confirmBlock(form.saved);
  const { id } = expense;
  const { moveTo } = form.saved;
  const leave = (said: string) => {
    toast.success(said);
    onClose();
  };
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
        <Button type="button" variant="ghost" size="icon" aria-label={t('expenses.drawer.rescan')} title={t('expenses.drawer.rescan')} disabled={form.saving} onClick={form.rescan}>
          <RotateCw aria-hidden="true" />
        </Button>
        {!form.saved.everConfirmed && <DeleteButton onDelete={() => form.act(() => deleteExpense(cache, companyId, id)).then(() => leave(t('expenses.drawer.deleted')))} />}
        <RejectButton
          suggested={form.saved.suggestedRejectReason}
          onReject={(rejection) => form.act((version) => rejectExpense(cache, companyId, id, version, rejection)).then(() => leave(t('expenses.drawer.rejected')))}
        />
        {moveTo !== null && (
          <MoveButton
            name={moveTo.name}
            onMove={() => form.act((version) => moveExpense(cache, companyId, id, version, moveTo.companyId)).then(() => leave(t('expenses.drawer.moved', { name: moveTo.name })))}
          />
        )}
        <Button
          type="button"
          disabled={block !== null || form.saving}
          onClick={() =>
            form.confirm(() => {
              toast.success(t('expenses.drawer.confirmed'));
              onClose();
            })
          }
        >
          {t('expenses.drawer.confirm')}
        </Button>
      </div>
    </>
  );
}

// „Отхвърли“: the dialog asks why, with the four reasons of an expense. The one what is flagged points to (another
// recipient, a duplicate, not an invoice) is chosen already; without a reason nothing is sent, and „Друго“ asks for
// its text. The expense stays, as a row of the table with the reason.
function RejectButton({ suggested, onReject }: { readonly suggested: ExpenseRejectReason | null; readonly onReject: (rejection: ExpenseRejection) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ExpenseRejectReason | null>(suggested);
  const [text, setText] = useState('');
  const [missing, setMissing] = useState<'reason' | 'text' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const once = useRunOnce();

  const show = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setReason(suggested);
    setText('');
    setMissing(null);
    setFailure(null);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = text.trim();
    if (reason === null) return setMissing('reason');
    if (reason === 'other' && typed === '') return setMissing('text');
    setMissing(null);
    setFailure(null);
    void once.run(() => onReject(reason === 'other' ? { reason, text: typed } : { reason }).catch((error: unknown) => setFailure(failureText(error))));
  };

  return (
    <>
      <Button type="button" variant="outline" onClick={() => show(true)}>
        {t('expenses.drawer.reject')}
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('expenses.reject.title')}</DialogTitle>
            <DialogDescription>{t('expenses.reject.description')}</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
            <fieldset className="flex min-w-0 flex-col gap-1">
              <legend className="sr-only">{t('expenses.reject.reason')}</legend>
              {EXPENSE_REJECT_REASONS.map((one) => (
                <label key={one} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-secondary">
                  <input type="radio" name="expense-reject-reason" className="size-4 shrink-0 accent-foreground" checked={reason === one} onChange={() => setReason(one)} />
                  <span className="min-w-0 wrap-break-word">
                    {rejectionText({ reason: one, text: null })}
                    {one === suggested && <span className="ml-2 text-xs text-muted-foreground">{t('expenses.reject.suggested')}</span>}
                  </span>
                </label>
              ))}
            </fieldset>
            {reason === 'other' && (
              <FormField name="expense-reject-text" label={t('expenses.reject.text')} error={missing === 'text' ? t('expenses.reject.textRequired') : undefined}>
                <Input type="text" autoComplete="off" maxLength={EXPENSE_REJECT_TEXT_MAX} value={text} onChange={(event) => setText(event.target.value)} />
              </FormField>
            )}
            {(missing === 'reason' || failure !== null) && (
              <p role="alert" className="text-sm text-destructive">
                {failure ?? t('expenses.reject.reasonRequired')}
              </p>
            )}
            <DialogActions actionLabel={t('expenses.drawer.reject')} pending={once.pending} onCancel={() => show(false)} />
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

// An action a question stands before („Изтрий“, „Премести във …“): its refusal is said, and the question stays open.
const said = (work: () => Promise<void>) => () =>
  work().catch((error: unknown) => {
    toast.error(failureText(error));
    throw error;
  });

// „Изтрий“ of an expense that was never confirmed: it and its file are gone for good, so it asks first.
function DeleteButton({ onDelete }: { readonly onDelete: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="ghost" size="icon" aria-label={t('expenses.drawer.delete')} title={t('expenses.drawer.delete')} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" />
      </Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={t('expenses.delete.title')} description={t('expenses.delete.description')} actionLabel={t('expenses.drawer.delete')} onConfirm={said(onDelete)} />
    </>
  );
}

// „Премести във …“: the document names another company of the person as its recipient. The expense and its file go
// there and nothing of them stays here, so it asks first.
function MoveButton({ name, onMove }: { readonly name: string; readonly onMove: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" className="h-auto min-h-10 max-w-full py-2 whitespace-normal" onClick={() => setOpen(true)}>
        <span className="min-w-0 wrap-break-word">{t('expenses.drawer.moveTo', { name })}</span>
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('expenses.move.title', { name })}
        description={t('expenses.move.description', { name })}
        actionLabel={t('expenses.move.action')}
        onConfirm={said(onMove)}
      />
    </>
  );
}

const nothing = (): void => undefined;
const noAction = (): Promise<void> => Promise.resolve();

// While the scan runs: the page and a skeleton of the form. The drawer may be closed: the expense stays and fills. A
// confirmed or a rejected expense is only read: its form as it was left, with its sum in euro. Below it, what returns
// it to the check with the same values: „Поправи“ and „Сканирай наново“ on a confirmed one (the new scan replaces
// nothing: what it read otherwise comes as warnings with the two values), „Върни за проверка“ on a rejected one, which
// can also be deleted if it was never confirmed.
function NotAwaiting({ companyId, expense, onOpen, onClose }: { readonly companyId: string; readonly expense: Expense; readonly onOpen: (expenseId: string) => void; readonly onClose: () => void }) {
  const cache = useQueryClient();
  const once = useRunOnce();
  const scanning = expense.status === 'scanning';
  const treatments = useExpenseTreatments(companyId, expense.issueDate ?? todaySofia());
  const { id, version } = expense;
  // The refusal is said; when the expense is another one by now, it is read again.
  const run = (work: () => Promise<unknown>, done: string) =>
    void once.run(async () => {
      try {
        await work();
        toast.success(done);
      } catch (error) {
        toast.error(failureText(error));
        void cache.invalidateQueries({ queryKey: expenseKeys.one(companyId, id) });
      }
    });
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
          <ExpenseFormFields
            form={{ saved: expense, values: valuesOf(expense), saving: false, change: nothing, dismiss: nothing, confirm: nothing, rescan: nothing, act: noAction }}
            treatments={treatments.data?.items ?? []}
            onOpenExpense={onOpen}
            readOnly
          />
        )}
      </Columns>
      {!scanning && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3 md:px-6">
          <span className="mr-auto min-w-0 text-sm wrap-break-word text-muted-foreground">
            {expense.rejection === null ? t('expenses.drawer.confirmedNote') : t('expenses.drawer.rejectedFor', { reason: rejectionText(expense.rejection) })}
          </span>
          {expense.status === 'confirmed' && (
            <Button type="button" variant="outline" disabled={once.pending} onClick={() => run(() => rescanExpense(cache, companyId, id, version), t('expenses.drawer.rescanStarted'))}>
              <RotateCw aria-hidden="true" />
              {t('expenses.drawer.rescan')}
            </Button>
          )}
          {expense.status === 'rejected' && !expense.everConfirmed && (
            <DeleteButton
              onDelete={async () => {
                await deleteExpense(cache, companyId, id);
                toast.success(t('expenses.drawer.deleted'));
                onClose();
              }}
            />
          )}
          <Button type="button" disabled={once.pending} onClick={() => run(() => reopenExpense(cache, companyId, id, version), t('expenses.drawer.reopened'))}>
            {t(expense.status === 'confirmed' ? 'expenses.drawer.fix' : 'expenses.drawer.reopen')}
          </Button>
        </div>
      )}
    </>
  );
}

interface ExpensePagesProps {
  readonly companyId: string;
  readonly expense: Pick<Expense, 'id' | 'fileName' | 'pages'>;
  readonly className?: string;
}

// The image of a page is large (about 1600 points wide), so that small print reads when zoomed: „По ширина“ in the
// strip of a phone is about a fifth of it.
const ZOOM_LIMITS = { min: 0.1, max: 4 };

// The pages of the document of an expense, as the images the scan read: one page at a time, with the zoom of
// FileViewer, and a step to the page before and after when there are several. The address of an image lives a few
// minutes, so FileViewer gets a function that reads the expense again for a fresh one.
function ExpensePages({ companyId, expense, className }: ExpensePagesProps) {
  const [shown, setShown] = useState(1);
  const count = expense.pages.length;
  const page = Math.min(shown, Math.max(count, 1));
  const { id } = expense;
  const getUrl = useCallback(async () => {
    const fresh = await readExpense(companyId, id);
    const image = fresh.pages.find((one) => one.pageNumber === page)?.image;
    if (image === undefined) throw new Error('The expense has no such page');
    return image.url;
  }, [companyId, id, page]);

  return (
    <div className={cn('flex min-h-0 flex-col gap-2', className)}>
      {count > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <IconButton tone="secondary" icon={ChevronLeft} label={t('expenses.drawer.previousPage')} disabled={page <= 1} onClick={() => setShown(page - 1)} />
          <span aria-live="polite" className="tabular-nums">
            {t('expenses.drawer.pageOf', { page, count })}
          </span>
          <IconButton tone="secondary" icon={ChevronRight} label={t('expenses.drawer.nextPage')} disabled={page >= count} onClick={() => setShown(page + 1)} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-chip">
        <FileViewer file={count === 0 ? null : { name: t('expenses.drawer.pageFile', { name: expense.fileName, page }), mimeType: 'image/png', getUrl }}
          zoomLimits={ZOOM_LIMITS} />
      </div>
    </div>
  );
}
