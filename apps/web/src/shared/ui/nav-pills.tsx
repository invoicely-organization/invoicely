import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from './utils';

// The menu of the prototype (invoicly-ui src/app/shell/Header.tsx `.nav`): one white pill with the points in a row;
// the point of the open screen is a black pill with white text and aria-current="page". The name of the <nav> and the
// points come from outside: a point is a <button> (as „Още“, which opens a panel and carries `expanded`), or, with
// `asChild`, its one child (a router Link).
// INV-213 К7: when the place is narrower than the points (a phone), the pill scrolls sideways inside itself and is
// never wider than its place, so the page does not scroll; when it is drawn, the current point is scrolled into sight.
interface NavPillsProps extends Omit<React.ComponentProps<'nav'>, 'aria-label' | 'ref'> {
  /** The name of the menu for a screen reader, e.g. „Меню на фирмата“. */
  readonly label: string;
}

function NavPills({ label, className, children, ...props }: NavPillsProps) {
  const navRef = React.useRef<HTMLElement>(null);
  const shown = React.useRef<HTMLElement | null>(null);

  // After every render: when the current point is another element than the one last brought into sight, the pill
  // scrolls so that it stands in the middle (the browser keeps the scroll inside its ends). A scroll of the person is
  // left alone until the current point changes.
  React.useLayoutEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]') ?? null;
    if (nav === null || current === null || current === shown.current) return;
    shown.current = current;
    nav.scrollLeft = current.offsetLeft + current.offsetWidth / 2 - nav.clientWidth / 2;
  });

  return (
    <nav
      ref={navRef}
      data-slot="nav-pills"
      aria-label={label}
      className={cn('relative flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-full bg-card p-1', className)}
      {...props}
    >
      {children}
    </nav>
  );
}

interface NavPillProps extends Omit<React.ComponentProps<'button'>, 'aria-current' | 'aria-expanded'> {
  /** The point of the open screen. */
  readonly current?: boolean;
  /** For a point that opens a panel (as „Още“). */
  readonly expanded?: boolean;
  readonly asChild?: boolean;
}

function NavPill({ current = false, expanded, asChild = false, className, type, ...props }: NavPillProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      data-slot="nav-pill"
      type={asChild ? type : (type ?? 'button')}
      aria-current={current ? 'page' : undefined}
      aria-expanded={expanded}
      className={cn(
        'inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-4.5 text-sm font-medium no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        current ? 'bg-inverse text-inverse-foreground' : 'text-foreground hover:bg-secondary',
        className,
      )}
      {...props}
    />
  );
}

export { NavPill, NavPills };
export type { NavPillProps, NavPillsProps };
