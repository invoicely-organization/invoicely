import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { Badge } from '../../shared/ui/badge';
import { cn } from '../../shared/ui/utils';
import type { Urgency } from './task-queries';
import { taskTexts as t } from './texts';

// The grey row of a deadline or a task (INV-86 К22, К23; A1-tablo.png „Следващите 7 дни“, A2-mesecat.png): the title,
// under it the muted line, the chip on the right. INV-214's ListRow is not in shared/ui yet: INV-218 swaps this for it.
const ROW = 'flex items-center gap-3 rounded-lg bg-muted px-4 py-3';

interface RowContentProps {
  readonly title: string;
  readonly line: string;
  readonly chip?: ReactNode;
}

// The title and the muted line under it on the left; the chip on the right, in the middle of the height of the row, as
// „21 за потвърждение“ on A2-mesecat.png and „НАП“ on A1-tablo.png.
function RowContent({ title, line, chip }: RowContentProps) {
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{line}</p>
      </div>
      {chip}
    </>
  );
}

// A row without a click („Срокове“, К22).
export function TaskRow(props: RowContentProps) {
  return (
    <div data-slot="task-row" className={ROW}>
      <RowContent {...props} />
    </div>
  );
}

interface TaskLinkRowProps extends RowContentProps {
  // The address the row leads to, with `$companyId` (К23: where „Отвори“ leads for the same kind of task).
  readonly to: '/c/$companyId' | '/c/$companyId/deadlines';
  readonly companyId: string;
}

// A row that is one link, with the arrow on the right („Задачи“, К23).
export function TaskLinkRow({ to, companyId, ...content }: TaskLinkRowProps) {
  return (
    <Link
      to={to}
      params={{ companyId }}
      data-slot="task-row"
      className={cn(
        ROW,
        'text-foreground no-underline outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card',
      )}
    >
      <RowContent {...content} />
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

// The red chip of a deadline that is passed or due in up to 3 days; none further ahead (К22).
export function UrgencyBadge({ urgency }: { readonly urgency: Urgency | null }) {
  if (urgency === null) return null;
  return <Badge variant="destructive">{urgency === 'overdue' ? t.overdue : t.dueSoon}</Badge>;
}

// The grey chip of a reminder (К7, К22).
export function ReminderBadge() {
  return <Badge variant="secondary">{t.reminder}</Badge>;
}

// The small label above a group of rows: „Октомври 2026“, „Напомняния“ (К19, К22).
export function GroupLabel({ children }: { readonly children: ReactNode }) {
  return <h2 className="text-xs font-semibold uppercase tracking-label text-muted-foreground">{children}</h2>;
}
