import { Badge } from '../../shared/ui/badge';
import type { Urgency } from './task-queries';
import { taskTexts as t } from './texts';

// The chips of a deadline and a reminder (INV-86 К22, К23); the rows are ListRow and the labels of the groups
// SectionLabel of shared/ui.

// The red chip of a deadline that is passed or due in up to 3 days; none further ahead (К22).
export function UrgencyBadge({ urgency }: { readonly urgency: Urgency | null }) {
  if (urgency === null) return null;
  return <Badge variant="destructive">{urgency === 'overdue' ? t.overdue : t.dueSoon}</Badge>;
}

// The grey chip of a reminder (К7, К22).
export function ReminderBadge() {
  return <Badge variant="secondary">{t.reminder}</Badge>;
}
