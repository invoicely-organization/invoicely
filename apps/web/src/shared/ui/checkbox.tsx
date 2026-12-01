import * as React from 'react';
import { cn } from './utils';

interface CheckboxProps extends Omit<React.ComponentProps<'input'>, 'type'> {
  /** The text next to the box; it is the name of the box for a screen reader („Има служители“). */
  readonly label: React.ReactNode;
}

// A yes-or-no setting of a form (INV-86: „Има служители“): the box of the browser in the colour of the theme (orange
// when it is on, the token `primary`), with its text in one <label>, so a click on the text switches it too. The focus
// outline of the theme (the token `ring`) is around the box: an outline, not a box-shadow ring, which a browser may not
// draw on its own box. The prototype has no own box, so the one of the browser stays.
function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label data-slot="checkbox" className={cn('flex w-fit cursor-pointer items-center gap-2.5 text-base', className)}>
      <input
        type="checkbox"
        className="size-4 shrink-0 cursor-pointer rounded-xs accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
      {label}
    </label>
  );
}

export { Checkbox };
export type { CheckboxProps };
