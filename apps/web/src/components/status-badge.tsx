import { Badge } from './badge';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'error';

// The four tones on the chips of components Badge: neutral grey, done green, waiting yellow, refused or overdue red.
const VARIANT = {
  neutral: 'secondary',
  success: 'success',
  warning: 'warning',
  error: 'destructive',
} as const satisfies Record<StatusTone, 'secondary' | 'success' | 'warning' | 'destructive'>;

interface StatusBadgeProps {
  readonly tone: StatusTone;
  /** The status in words: the colour is never the only sign. */
  readonly label: string;
}

// The status of a row or a document, its text with one of four tones. The one status chip of
// the screens (DocumentStatusBadge is built on it).
export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <Badge variant={VARIANT[tone]} data-tone={tone}>
      {label}
    </Badge>
  );
}
