import * as React from 'react';
import { cn } from './utils';

interface CheckboxProps extends Omit<React.ComponentProps<'input'>, 'type'> {
  /** The text next to the box; it is the name of the box for a screen reader („Има служители“). */
  readonly label: React.ReactNode;
}

// The box of the browser in the colour of the theme (orange when it is on, the token `primary`). The focus outline of
// the theme (the token `ring`) is around the box: an outline, not a box-shadow ring, which a browser may not draw on its
// own box. The prototype has no own box, so the one of the browser stays.
const BOX =
  'shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

// A yes-or-no setting of a form („Има служители“): the box with its text in one <label>, so a click on the text
// switches it too.
function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label data-slot="checkbox" className={cn('flex w-fit cursor-pointer items-center gap-2.5 text-base', className)}>
      <input
        type="checkbox"
        className={cn(BOX, 'size-4 rounded-xs disabled:cursor-not-allowed disabled:opacity-50')}
        {...props}
      />
      {label}
    </label>
  );
}

interface TableCheckboxProps extends Omit<React.ComponentProps<'input'>, 'type' | 'aria-label'> {
  /** The name of the box for a screen reader („Петър Иванов: Петров Строй ЕООД“): its row and column say it to the eye. */
  readonly label: string;
  /** A disabled box that is locked is dimmed; one that only shows (an invitation) keeps its colour. */
  readonly dim?: boolean;
}

// A box in a cell of a table, without a text of its own, in a 44px square, so a finger reaches it on a phone.
function TableCheckbox({ label, dim = false, className, ...props }: TableCheckboxProps) {
  return (
    <span data-slot="table-checkbox" className={cn('mx-auto flex size-11 items-center justify-center', className)}>
      <input
        type="checkbox"
        className={cn(BOX, 'size-5 disabled:cursor-default', dim ? 'disabled:opacity-50' : 'disabled:opacity-100')}
        aria-label={label}
        {...props}
      />
    </span>
  );
}

export { Checkbox, TableCheckbox };
export type { CheckboxProps, TableCheckboxProps };
