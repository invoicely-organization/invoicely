import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Sparkles } from 'lucide-react';
import { cn } from './utils';

// The AI box of the prototype (HTML prototype `.aibox`, lines 455–460; reports/prototype-design-diff.md, section 3,
// „AI кутия“): the spark, a bold heading and a line of text under it, where the AI says what it found or asks
// („AI: Необичайна сума“). The ordinary box is grey; the variant `signal` is the soft yellow with the heading in the
// colour of a warning, and its heading starts with words, so the meaning is never only in the colour (ADR-001 §16). It
// only shows: the heading and the text come ready from the screen, and so do the buttons under the text („Наред е“,
// „Защо е наред?“), in one row in the order given and one under the other on a phone.
// Not the status block (`Alert`, HTML:231–238): that one is a role="alert" announced at once, with its own size and
// padding; this box is read in the order of the page, and its heading is a heading of the level the screen gives.
const aiBoxVariants = cva('flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-base', {
  variants: {
    variant: {
      default: 'bg-muted',
      signal: 'bg-warning-soft',
    },
  },
  defaultVariants: { variant: 'default' },
});

const headingVariants = cva('font-sans text-base font-bold', {
  variants: {
    variant: {
      default: 'text-foreground',
      signal: 'text-warning',
    },
  },
  defaultVariants: { variant: 'default' },
});

type AiBoxHeadingLevel = 2 | 3 | 4 | 5 | 6;

interface AiBoxProps extends Omit<React.ComponentProps<'div'>, 'title'>, VariantProps<typeof aiBoxVariants> {
  // The heading, with its words („AI: Възможен дубликат“).
  readonly title: string;
  // The level of the heading where the screen puts the box.
  readonly level: AiBoxHeadingLevel;
  // The buttons the screen gives, shown under the text.
  readonly actions?: React.ReactNode;
}

function AiBox({ className, variant, title, level, actions, children, ...props }: AiBoxProps) {
  const Heading = `h${level}` as const;
  return (
    <div data-slot="ai-box" className={cn(aiBoxVariants({ variant }), className)} {...props}>
      {/* As high as one line of the heading, so the spark is in the middle of its first line. */}
      <span aria-hidden="true" className="flex h-lh shrink-0 items-center">
        <Sparkles className="size-4 text-brand" />
      </span>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Heading className={headingVariants({ variant })}>{title}</Heading>
        {children ? <p className="text-sm wrap-break-word text-foreground">{children}</p> : null}
        {actions ? <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:*:flex-auto">{actions}</div> : null}
      </div>
    </div>
  );
}

export { AiBox };
export type { AiBoxHeadingLevel, AiBoxProps };
