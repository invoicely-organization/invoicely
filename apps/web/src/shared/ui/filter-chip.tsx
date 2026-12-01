import * as React from 'react';
import { cn } from './utils';

// The filter chip of the prototype (invoicly-ui Chip `.filter`, the HTML prototype `.fchip`; Д1 „Документи“): a white
// pill-button with a label and, after it, a count in lighter type („Разходи 14“). The chosen one is black with white
// text. Unlike Badge, which only shows a status, this is a toggle button (aria-pressed); the screen decides what is
// chosen and what a click does. On a phone it is 40px high (a touch target), on a wider screen as high as its text.
interface FilterChipProps extends Omit<React.ComponentProps<'button'>, 'type' | 'aria-pressed'> {
  readonly pressed?: boolean;
  // Shown after the label; 0 is shown as „0“, no count shows only the label.
  readonly count?: number;
}

function FilterChip({ className, pressed = false, count, children, ...props }: FilterChipProps) {
  return (
    <button
      type="button"
      data-slot="filter-chip"
      aria-pressed={pressed}
      className={cn(
        'group/chip inline-flex min-h-10 shrink-0 items-center gap-1.75 whitespace-nowrap rounded-full bg-background px-3.5 py-2 text-sm leading-tight font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 not-aria-pressed:hover:inset-shadow-line aria-pressed:bg-inverse aria-pressed:text-inverse-foreground md:min-h-0',
        className,
      )}
      {...props}
    >
      {children}
      {count === undefined ? null : (
        <span className="text-2xs font-normal text-muted-foreground tabular-nums group-aria-pressed/chip:text-inherit group-aria-pressed/chip:opacity-70">
          {count}
        </span>
      )}
    </button>
  );
}

export { FilterChip };
export type { FilterChipProps };
