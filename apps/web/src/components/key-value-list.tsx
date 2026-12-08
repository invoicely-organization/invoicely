import * as React from 'react';
import { cn } from './utils';

// The column of „label: value“ pairs (reports/prototype-design-diff.md, section 3 „Двойки „етикет: стойност““; HTML
// `.kv`, lines 327–330): the data of a firm or of a document. A description list, so a screen reader reads the pairs as
// terms and their values: `KeyValueList` is the <dl>, `KeyValue` one pair (a <div> with the <dt> and the <dd>).
// The label is muted, in a column of one width (w-30, the prototype's 120 px as a step of the scale, 6.6 item 11), and
// the value stands next to it; under 768 px (md) the value goes under its label (as the prototype's `.g-kv` on a
// phone). A missing value (nothing, null, an empty text) shows the dash „—“; the value 0 is a value.
function KeyValueList({ className, ...props }: React.ComponentProps<'dl'>) {
  return <dl data-slot="key-value-list" className={cn('flex flex-col gap-2.5', className)} {...props} />;
}

interface KeyValueProps extends Omit<React.ComponentProps<'div'>, 'children'> {
  /** The label, e.g. „Фирма“. */
  readonly label: React.ReactNode;
  /** The value; without it, „—“. */
  readonly children?: React.ReactNode;
}

const MISSING = '—';

function KeyValue({ label, children, className, ...props }: KeyValueProps) {
  const missing = children === undefined || children === null || children === false || children === '';
  return (
    <div data-slot="key-value" className={cn('flex flex-col gap-x-3 gap-y-0.5 md:flex-row', className)} {...props}>
      <dt className="text-sm text-muted-foreground md:w-30 md:shrink-0">{label}</dt>
      <dd className="min-w-0 wrap-break-word">{missing ? MISSING : children}</dd>
    </div>
  );
}

export { KeyValue, KeyValueList };
export type { KeyValueProps };
