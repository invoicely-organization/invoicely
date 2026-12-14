import * as React from 'react';
import { cn } from './utils';

// The loading state is a skeleton of the same layout.
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="skeleton" className={cn('animate-pulse rounded-sm bg-chip', className)} {...props} />;
}

export { Skeleton };
