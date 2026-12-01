import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

// The status block of the prototype: a tinted box without a border. The text stays dark (the status colour on its soft
// tint is below 4.5:1 for green); the colour is in the background and in the icon.
const alertVariants = cva(
  'relative grid w-full grid-cols-1 items-start gap-y-0.5 rounded-xl px-4.5 py-3.5 text-base text-foreground has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-3 [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current',
  {
    variants: {
      variant: {
        default: 'bg-muted',
        destructive: 'bg-destructive-soft [&>svg]:text-destructive',
        success: 'bg-success-soft [&>svg]:text-success',
        warning: 'bg-warning-soft [&>svg]:text-warning',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

function Alert({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={cn('col-start-2 min-h-4 font-display font-bold tracking-tight', className)} {...props} />;
}

function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-description"
      className={cn('col-start-2 grid justify-items-start gap-1 text-base [&_p]:leading-normal', className)}
      {...props}
    />
  );
}

export { Alert, AlertTitle, AlertDescription };
