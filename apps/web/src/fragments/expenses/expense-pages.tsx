import { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { FileViewer } from '../../components/file-viewer';
import { IconButton } from '../../components/icon-button';
import { cn } from '../../components/utils';
import { t } from '../../i18n/t';
import { readExpense, type Expense } from '../../services/expenses';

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
export function ExpensePages({ companyId, expense, className }: ExpensePagesProps) {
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
