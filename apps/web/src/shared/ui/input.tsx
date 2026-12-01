import * as React from 'react';
import { cn } from './utils';

// A field of the prototype: white, 40px high, rounded-md (12px); on hover and focus its edge turns dark, and the focus
// ring of the theme is around it. On a phone the text is text-lg (16px), so that iOS does not zoom in.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3.5 py-1 text-lg transition-colors outline-none placeholder:text-muted-foreground file:border-0 file:bg-transparent file:text-sm file:font-medium hover:border-foreground focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:hover:border-destructive aria-invalid:focus-visible:border-destructive md:text-base',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
