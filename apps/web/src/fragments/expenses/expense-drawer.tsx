import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RotateCw, Trash2 } from 'lucide-react';
import { EXPENSE_REJECT_REASONS, EXPENSE_REJECT_TEXT_MAX, type ExpenseRejectReason } from '@invoicely/shared';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { DialogActions } from '../../components/dialog-actions';
import { FileCrop } from '../../components/file-crop';
import { FileViewer } from '../../components/file-viewer';
import type { FileMark } from '../../components/file-viewer-marks';
import type { FileViewerFile } from '../../components/file-viewer-source';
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
import { ExpenseFormFields, confirmBlock, expenseFieldOf, fieldLabel, focusExpenseField } from './expense-form';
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
// form that stays in its place while the form scrolls: a cut of the page around the field in hand, or around the first
// flagged field; „Увеличи документа“ opens the whole page there, with its zoom. The field a person is in is marked on the picture, and a click on
// a place of the picture leads to its field.
function Columns({ companyId, expense, children }: { readonly companyId: string; readonly expense: Expense; readonly children: React.ReactNode }) {
  // With no place at all (the scan runs, failed, or gave none) the strip has nothing to come to: it starts as the whole
  // page, large enough to read.
  const [tall, setTall] = useState(expense.places.length === 0);
  // The field in hand: the last one a person entered, or picked on the picture.
  const [active, setActive] = useState<string | null>(null);
  const pick = (field: string) => {
    setActive(field);
    focusExpenseField(field);
  };
  const cut = stripPlace(expense, active);
  const cutFile = usePageFile(companyId, expense, cut?.page ?? expense.pages[0]?.pageNumber ?? null);
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row md:gap-6 md:px-6">
      <div className="flex shrink-0 flex-col gap-1 px-4 pb-1 md:hidden">
        {tall || cutFile === null ? (
          <ExpensePages companyId={companyId} expense={expense} active={active} onPick={pick} className="h-80" />
        ) : (
          <FileCrop file={cutFile} rect={cut} className="h-32 rounded-xl border bg-chip" />
        )}
        <Button type="button" variant="ghost" size="sm" className="self-center" aria-expanded={tall} onClick={() => setTall(!tall)}>
          {tall ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
          {t(tall ? 'expenses.drawer.smallerPage' : 'expenses.drawer.largerPage')}
        </Button>
      </div>
      <ExpensePages companyId={companyId} expense={expense} active={active} onPick={pick} className="w-1/2 shrink-0 pb-4 max-md:hidden" />
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4 md:px-1"
        onFocusCapture={(event) => {
          const field = expenseFieldOf(event.target);
          if (field !== null) setActive(field);
        }}
      >
        {children}
      </div>
    </div>
  );
}

const failureText = (error: unknown): string => (error instanceof ApiError ? error.message : t('form.actionFailed'));

type Place = Expense['places'][number];

// What the strip of a phone is cut around: the place of the field in hand, else of the first flagged field that has
// one. Null: the whole page (the field in hand has no place, or nothing with a place is flagged).
function stripPlace(expense: Pick<Expense, 'places' | 'problems'>, active: string | null): Place | null {
  if (active !== null) return expense.places.find((place) => place.field === active) ?? null;
  for (const problem of expense.problems) {
    const place = expense.places.find((one) => one.field === problem.field && one.severity !== null);
    if (place !== undefined) return place;
  }
  return null;
}

// An expense that awaits a confirmation: the form, kept as it is typed, and the actions. „Потвърди“ is stopped while an
// error is flagged, with what stops it said next to it; the warnings do not stop it. After the confirmation the drawer
// closes and the expense is a row of the table. „Сканирай наново“ has the AI read the file again: the form gives way to
// the scan and comes back filled. „Отхвърли“ asks why. An expense that was never confirmed can be deleted, and moved
// to the other company of the person its document names as the recipient. Each of them sends what is typed first.
function Awaiting({ companyId, expense, onOpen, onClose }: { readonly companyId: string; readonly expense: Expense; readonly onOpen: (expenseId: string) => void; readonly onClose: () => void }) {
  const cache = useQueryClient();
  const form = useExpenseForm(companyId, expense, () => void refreshPendingExpenses(cache, companyId));
  const treatments = useExpenseTreatments(companyId, todaySofia());
  const { id } = expense;
  const { moveTo } = form.saved;
  const stopped = confirmBlock(form.saved);
  // Only a rejection is left, unless the expense can go to the company its document names.
  const block = stopped === t('expenses.drawer.rejectOnly') && moveTo !== null ? t('expenses.drawer.rejectOrMove') : stopped;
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
        {/* The dialog opens at the reason that is chosen already, not at the first one of the list. */}
        <DialogContent
          onOpenAutoFocus={(event) => {
            const chosen = event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector('input[type="radio"]:checked') : null;
            if (!(chosen instanceof HTMLElement)) return;
            event.preventDefault();
            chosen.focus();
          }}
        >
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
  readonly expense: Pick<Expense, 'id' | 'fileName' | 'pages' | 'places'>;
  /** The field in hand: its place is marked, and its page is the one shown. */
  readonly active: string | null;
  /** A click on the place of a field. */
  readonly onPick: (field: string) => void;
  readonly className?: string;
}

// The image of a page is large (about 1600 points wide), so that small print reads when zoomed: „По ширина“ in the
// strip of a phone is about a fifth of it.
const ZOOM_LIMITS = { min: 0.1, max: 4 };
// The image of a page is a JPEG, whatever the uploaded file is.
const PAGE_MIME = 'image/jpeg';

// The image of the page `pageNumber` of the file of an expense, as FileViewer and FileCrop take it. The address of an
// image lives a few minutes, so they get a function that reads the expense again for a fresh one. Null: no such page.
function usePageFile(companyId: string, expense: Pick<Expense, 'id' | 'fileName' | 'pages'>, pageNumber: number | null): FileViewerFile | null {
  const { id, fileName } = expense;
  const getUrl = useCallback(async () => {
    const fresh = await readExpense(companyId, id);
    const image = fresh.pages.find((one) => one.pageNumber === pageNumber)?.image;
    if (image === undefined) throw new Error('The expense has no such page');
    return image.url;
  }, [companyId, id, pageNumber]);
  const name = pageNumber === null ? null : t('expenses.drawer.pageFile', { name: fileName, page: pageNumber });
  return useMemo(() => (name === null ? null : { name, mimeType: PAGE_MIME, getUrl }), [name, getUrl]);
}

// The pages of the document of an expense, as the images the scan read: one page at a time, with the zoom of
// FileViewer, and a step to the page before and after when there are several. Over the page stand the places of its
// fields: a flagged one with the label of what the AI read, the one in hand outlined. A page is known by its number in
// the file, which is not its place among the pages of the expense: the second document of a file starts at page 2.
function ExpensePages({ companyId, expense, active, onPick, className }: ExpensePagesProps) {
  const [shown, setShown] = useState(0);
  const count = expense.pages.length;
  const at = Math.min(shown, Math.max(count - 1, 0));
  const pageNumber = expense.pages[at]?.pageNumber ?? null;
  const file = usePageFile(companyId, expense, pageNumber);

  // A person enters another field: the page of its place is the one shown.
  const [followed, setFollowed] = useState<string | null>(null);
  if (active !== followed) {
    setFollowed(active);
    const page = expense.places.find((place) => place.field === active)?.page;
    const place = expense.pages.findIndex((one) => one.pageNumber === page);
    if (place >= 0) setShown(place);
  }

  const { places } = expense;
  const marks = useMemo(
    () =>
      places
        .filter((place) => place.page === pageNumber)
        .map((place): FileMark => {
          const read = place.read === null ? t('expenses.drawer.aiUnread') : t('expenses.drawer.aiRead', { text: place.read });
          return { id: place.field, rect: place, name: t('expenses.drawer.placeOf', { field: fieldLabel(place.field) }), label: place.severity === null ? null : read, tone: place.severity ?? 'warning' };
        }),
    [places, pageNumber],
  );

  return (
    <div className={cn('flex min-h-0 flex-col gap-2', className)}>
      {count > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <IconButton tone="secondary" icon={ChevronLeft} label={t('expenses.drawer.previousPage')} disabled={at <= 0} onClick={() => setShown(at - 1)} />
          <span aria-live="polite" className="tabular-nums">
            {t('expenses.drawer.pageOf', { page: at + 1, count })}
          </span>
          <IconButton tone="secondary" icon={ChevronRight} label={t('expenses.drawer.nextPage')} disabled={at >= count - 1} onClick={() => setShown(at + 1)} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-chip">
        <FileViewer file={file} zoomLimits={ZOOM_LIMITS} marks={marks} activeMark={active} onMarkClick={onPick} />
      </div>
    </div>
  );
}
