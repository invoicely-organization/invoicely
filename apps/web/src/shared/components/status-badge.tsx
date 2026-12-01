import { Badge } from '../ui/badge';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'error';

// The four tones on the chips of shared/ui Badge: neutral grey, done green, waiting yellow, refused or overdue red.
const VARIANT = {
  neutral: 'secondary',
  success: 'success',
  warning: 'warning',
  error: 'destructive',
} as const satisfies Record<StatusTone, 'secondary' | 'success' | 'warning' | 'destructive'>;

interface StatusBadgeProps {
  readonly tone: StatusTone;
  /** The status in words: the colour is never the only sign (ADR-001 §16). */
  readonly label: string;
}

// INV-109 "Какво правим": the status of a row or a document, its text with one of four tones. The one status chip of
// the screens (INV-107 builds DocumentStatusBadge on it).
export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <Badge variant={VARIANT[tone]} data-tone={tone}>
      {label}
    </Badge>
  );
}
