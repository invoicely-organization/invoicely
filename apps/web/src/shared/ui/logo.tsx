import * as React from 'react';
import { Slot, Slottable } from '@radix-ui/react-slot';
import { cn } from './utils';

// The logo of the prototype (invoicly-ui src/ui/Logo, HTML `.logo` and `.mark`): a white pill with the mark and the
// name. The mark is two overlapping squares, the orange one behind on the top left and the black one in front on the
// bottom right; it is decoration, so a screen reader reads only the name. The name comes from outside (children), as
// every text of a screen.
// INV-213 К2: with `asChild` the one child (a router Link) becomes the logo, with the mark put inside it, so the whole
// pill is the link: Tab reaches it and the focus ring shows. Without it the logo is a <span> that Tab does not reach.
// `compact` is the smaller text and the narrower padding of the prototype (`.top.compact .logo`).
interface LogoProps extends React.ComponentProps<'span'> {
  readonly compact?: boolean;
  readonly asChild?: boolean;
}

function Logo({ compact = false, asChild = false, className, children, ...props }: LogoProps) {
  const Comp = asChild ? Slot : 'span';
  return (
    <Comp
      data-slot="logo"
      className={cn(
        'inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full bg-card font-display font-bold leading-tight text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        compact ? 'gap-2 pr-3.5 pl-2 text-base' : 'gap-2.5 pr-4.5 pl-2.5 text-lg',
        asChild && 'hover:inset-shadow-line',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="relative size-6 shrink-0">
        <span className="absolute top-0 left-0 size-3.5 rounded-sm bg-brand" />
        <span className="absolute right-0 bottom-0 size-3.5 rounded-sm bg-inverse" />
      </span>
      <Slottable>{children}</Slottable>
    </Comp>
  );
}

export { Logo };
export type { LogoProps };
