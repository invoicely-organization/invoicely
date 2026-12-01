import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { FirmDot } from './firm-dot';
import { cn } from './utils';

// The pill of the chosen firm in the top part (invoicly-ui src/app/shell/Header.tsx `FirmPill`, HTML `.firm-pill`): a
// white pill-button with the firm's square, its name and an arrow down; without a firm only the text (as „Всички
// фирми“). It opens the list of the firms (INV-90), so it carries aria-haspopup and aria-expanded; the list itself is
// not here. A long name is cut with „…“ inside the 320 px of the prototype; a screen reader reads it whole (the text of
// the button) and the hover shows it whole (title).
interface FirmPillProps extends Omit<React.ComponentProps<'button'>, 'children' | 'aria-expanded'> {
  /** The name of the chosen firm, or null when no firm is chosen. */
  readonly firmName: string | null;
  /** The text without a firm, e.g. „Всички фирми“. */
  readonly noFirmText: string;
  /** Whether the list of the firms is open. */
  readonly expanded: boolean;
}

function FirmPill({ firmName, noFirmText, expanded, className, type = 'button', ...props }: FirmPillProps) {
  const text = firmName ?? noFirmText;
  return (
    <button
      data-slot="firm-pill"
      type={type}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      title={text}
      className={cn(
        'inline-flex h-10 min-w-0 max-w-80 items-center gap-2 rounded-full bg-card px-3.5 text-base font-semibold text-foreground outline-none hover:inset-shadow-line focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        className,
      )}
      {...props}
    >
      {firmName !== null && <FirmDot name={firmName} />}
      <span className="min-w-0 truncate">{text}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
    </button>
  );
}

export { FirmPill };
export type { FirmPillProps };
