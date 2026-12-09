import * as React from 'react';
import { cn } from './utils';

// A field of several lines (INV-219: „Бележка“ of an invoice), drawn as Input: white, rounded-md, the dark edge on
// hover and focus with the ring of the theme. It grows with the hand of the person, down only.
function Textarea({ className, rows = 3, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      rows={rows}
      data-slot="textarea"
      className={cn(
        'flex w-full min-w-0 resize-y rounded-md border border-input bg-background px-3.5 py-2 text-lg transition-colors outline-none placeholder:text-muted-foreground hover:border-foreground focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:hover:border-destructive aria-invalid:focus-visible:border-destructive md:text-base',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
