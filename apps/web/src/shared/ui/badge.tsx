import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

// The status chip of the prototype: a pill with a soft tint and coloured text. `secondary` is the neutral grey one,
// `warning` waits on a person or a deadline, `destructive` is refused or overdue, `success` is done, `outline` names a
// kind of document. `success` is green on white with an outline: green on the soft green is 3.97:1, on white 4.69:1.
const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary: 'bg-chip text-muted-foreground',
        destructive: 'bg-destructive-soft text-destructive',
        success: 'bg-card text-success inset-shadow-line',
        warning: 'bg-warning-soft text-warning',
        outline: 'font-medium text-foreground inset-shadow-line',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

interface BadgeProps extends React.ComponentProps<'span'>, VariantProps<typeof badgeVariants> {
  readonly asChild?: boolean;
}

function Badge({ className, variant, asChild = false, ...props }: BadgeProps) {
  const Comp = asChild ? Slot : 'span';
  return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
