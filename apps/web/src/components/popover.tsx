import * as React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from './utils';

// The floating panel of the prototype (invoicly-ui Popover; the HTML prototype `.pop`, `.firm-pop`; А1 „Меню за
// фирма“): the shadcn popover on Radix. A white panel with a hairline, rounded-2xl and the one shadow of what floats,
// 8px under the button that opens it. Radix gives the behaviour of ADR-001 §16: the button carries aria-expanded, the
// focus goes into the panel when it opens, Esc closes it and gives the focus back to the button, a click outside closes
// it. `align` puts its left (`start`) or right (`end`) edge under the same edge of the button; near the edge of the
// window it moves to stay 16px (the page gutter) inside. It is w-popover wide (the token of the theme, narrower on a
// phone) and at most 420px high (max-h-105); what is higher scrolls inside it. `label` names the panel
// (role="dialog") for a screen reader.
function Popover(props: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger(props: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

interface PopoverContentProps extends Omit<React.ComponentProps<typeof PopoverPrimitive.Content>, 'align' | 'aria-label'> {
  readonly label: string;
  readonly align?: 'start' | 'end';
}

function PopoverContent({ className, label, align = 'end', sideOffset = 8, collisionPadding = 16, ...props }: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        aria-label={label}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 max-h-105 w-popover overflow-y-auto rounded-2xl border bg-popover p-2 text-popover-foreground shadow-lg outline-none',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverContent, PopoverTrigger };
export type { PopoverContentProps };
