import * as React from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { ChevronLeft } from 'lucide-react';
import { cn } from './utils';

// The start of every screen (reports/prototype-design-diff.md, section 2 „Заглавие на страница“; HTML prototype `.ph`,
// `.back`): a small link back to the parent with an arrow to the left, the big title (the one h1 of the screen), one
// muted line under it and the actions on the right, at the bottom of the title block (`align-items: flex-end`).
// Under 768 px (md) the parts stand in a column, so the actions go under the title; above it they still wrap under a
// title that leaves them no room, as in the prototype (`flex-wrap`). The texts, the address and the actions come from
// outside: `back` is one element that renders an <a> (a router Link), given the look and the arrow here.
interface PageHeaderProps extends Omit<React.ComponentProps<'div'>, 'title'> {
  readonly title: React.ReactNode;
  /** The muted line under the title, e.g. „Всички фирми · октомври 2026“. */
  readonly description?: React.ReactNode;
  /** The link back, e.g. <Link to="/">Табло</Link>. */
  readonly back?: React.ReactElement;
  /** The buttons (and the search) on the right. */
  readonly actions?: React.ReactNode;
}

function PageHeader({ title, description, back, actions, className, ...props }: PageHeaderProps) {
  return (
    <div
      data-slot="page-header"
      className={cn('flex flex-col gap-x-5 gap-y-3.5 md:flex-row md:flex-wrap md:items-end md:justify-between', className)}
      {...props}
    >
      <div className="grid min-w-0 gap-1.5">
        {back !== undefined && (
          <Slot className="inline-flex w-fit items-center gap-1.5 rounded-xs py-0.5 text-sm font-medium text-muted-foreground no-underline outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas">
            <ChevronLeft aria-hidden="true" className="size-4 shrink-0" />
            <Slottable>{back}</Slottable>
          </Slot>
        )}
        <h1 className="wrap-break-word text-display font-bold tracking-tight">{title}</h1>
        {description !== undefined && <p className="text-muted-foreground">{description}</p>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export { PageHeader };
export type { PageHeaderProps };
