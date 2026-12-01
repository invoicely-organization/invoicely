import * as React from 'react';
import { cn } from './utils';

// ADR-001 §13: the loading state is a skeleton of the same layout.
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="skeleton" className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}

export { Skeleton };
