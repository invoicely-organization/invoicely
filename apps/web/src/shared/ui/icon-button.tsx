import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import { cn } from './utils';

// The round button with one icon of the prototype (invoicly-ui src/ui/IconButton, HTML `.rb`): 40 px, the icon 18 px.
// It has no text, so its name for a screen reader (`label`) is required: without it the code does not compile.
// `tone` is the surface it stands on: `card` white on the grey page, `secondary` grey on a white card (the close button
// of a dialog), `plain` with no background inside a pill; the gap around the focus ring has the colour of that surface.
// `dot` is the red dot on the top right (something new), with a ring in the colour of the button around it. `pressed`
// makes it a toggle (black, the icon white, aria-pressed); `expanded` is for a button that opens a panel (aria-expanded).
const iconButtonVariants = cva(
  'relative inline-grid size-10 shrink-0 place-items-center rounded-full text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      tone: {
        card: 'bg-card focus-visible:ring-offset-canvas',
        secondary: 'bg-secondary focus-visible:ring-offset-background',
        plain: 'bg-transparent focus-visible:ring-offset-background',
      },
    },
    defaultVariants: { tone: 'card' },
  },
);

interface IconButtonProps
  extends Omit<React.ComponentProps<'button'>, 'aria-label' | 'aria-pressed' | 'aria-expanded' | 'children'>,
    VariantProps<typeof iconButtonVariants> {
  /** The name a screen reader reads, e.g. „Затвори“. */
  readonly label: string;
  readonly icon: LucideIcon;
  readonly dot?: boolean;
  readonly pressed?: boolean;
  readonly expanded?: boolean;
}

function IconButton({ label, icon: Icon, tone, dot = false, pressed, expanded, className, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      data-slot="icon-button"
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      className={cn(
        iconButtonVariants({ tone }),
        pressed === true ? 'bg-inverse text-inverse-foreground' : 'hover:inset-shadow-line',
        className,
      )}
      {...props}
    >
      <Icon aria-hidden="true" className="size-4.5" />
      {dot && (
        <span
          aria-hidden="true"
          className={cn('absolute top-2 right-2.5 size-2 rounded-full bg-destructive ring-2', pressed === true ? 'ring-inverse' : 'ring-card')}
        />
      )}
    </button>
  );
}

export { IconButton, iconButtonVariants };
export type { IconButtonProps };
