import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { EXPENSE_FILE_TYPES } from '@invoicely/shared';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { PageState } from '../../components/page-state';
import { toast } from '../../components/toast';
import { cn } from '../../components/utils';
import { CompanyNoAccess, isNoAccess } from '../../fragments/company/company-no-access';
import { ExpenseBlock } from '../../fragments/expenses/expense-block';
import { ExpenseDrawer } from '../../fragments/expenses/expense-drawer';
import { PhoneUpload } from '../../fragments/expenses/phone-upload';
import { uploadExpenses, type UploadOutcome } from '../../fragments/expenses/upload-expenses';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { refreshPendingExpenses, uploadExpenseFile, usePendingExpenses } from '../../services/expenses';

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
// the address.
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
        </>
      )}
      <ExpenseDrawer companyId={companyId} expenseId={expenseId} onClose={onClose} onOpen={onOpen} />
    </section>
  );
}
