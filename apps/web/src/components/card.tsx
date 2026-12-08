import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

// A card is a white surface on the grey canvas: no border and no shadow. The variants are those of the prototype:
// `outlined` (a line around it), `brand` (the orange line of the card that asks for the main action), `dashed` (an empty
// place) and `warning` (a signal).
const cardVariants = cva('flex flex-col gap-stack rounded-3xl py-card text-card-foreground', {
  variants: {
    variant: {
      default: 'bg-card',
      outlined: 'bg-card inset-shadow-line',
      brand: 'bg-card inset-shadow-line-brand',
      dashed: 'border-2 border-dashed border-border bg-transparent',
      warning: 'bg-warning-soft',
    },
  },
  defaultVariants: { variant: 'default' },
});

function Card({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof cardVariants>) {
  return <div data-slot="card" className={cn(cardVariants({ variant }), className)} {...props} />;
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('flex flex-col gap-1.5 px-card', className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-title" className={cn('font-display text-xl font-bold leading-tight', className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('px-card', className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('flex items-center px-card', className)} {...props} />;
}

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
