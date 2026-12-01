import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

// The look of the prototype: every button is a pill. `default` is the one main action of a screen (orange), `outline` the
// ordinary button (white with an outline that turns dark on hover), `inverse` the dark one, `link` dark text underlined
// in the colour of the lines (size `inline` inside a line of text). Buttons are never green; red is only for a
// destructive confirmation.
// К8: every colour of the button is a token (bg-primary, text-primary-foreground, ring-ring), so a change of --primary
// in the theme changes every primary button and its focus ring. No colour transition: a change of the token shows at
// once, not after an animation.
const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'bg-background text-foreground inset-shadow-line hover:inset-shadow-line-strong',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-chip',
        inverse: 'bg-inverse text-inverse-foreground hover:bg-inverse/90',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'rounded-xs font-medium text-foreground underline decoration-border decoration-2 underline-offset-4 hover:decoration-foreground',
      },
      size: {
        default: 'h-10 px-4.5',
        sm: 'h-8 px-3.5 text-xs',
        lg: 'h-12 px-5.5 text-lg',
        icon: 'size-10',
        // A link inside a line of text (with `link`): no height and no padding of its own, and it wraps with the line (a
        // long name on a phone), e.g. the names of the firms in
        // „12 фирми: Фирма А ЕООД, Фирма Б ООД и др.“ on „Табло“ (INV-88; the prototype's `.link`).
        inline: 'h-auto whitespace-normal px-0 align-baseline',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

interface ButtonProps extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  readonly asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
export type { ButtonProps };
