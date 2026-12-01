import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils';

// The small label over a group (reports/prototype-design-diff.md, section 6.5 „SectionLabel“; HTML `.group-h`, line
// 206, `.sec-h`, line 488, `.agenda h3` and `.agenda h3.hot`, lines 591–592): small, semibold, in capitals with wide
// letters, muted. `accent` is the orange for text, for the group of today („днес · пн 30.11“). The text stays as it is
// given; the capitals come from the style. The prototype's group labels are headings, so with `asChild` the label is
// its one child (<SectionLabel asChild><h3>По-късно</h3></SectionLabel>), kept in the font of the text. The space
// around the label is the place of the group, not of the label.
const sectionLabelVariants = cva('font-sans text-xs font-semibold uppercase tracking-label', {
  variants: {
    variant: {
      default: 'text-muted-foreground',
      accent: 'text-primary-text',
    },
  },
  defaultVariants: { variant: 'default' },
});

interface SectionLabelProps extends React.ComponentProps<'p'>, VariantProps<typeof sectionLabelVariants> {
  readonly asChild?: boolean;
}

function SectionLabel({ variant, asChild = false, className, ...props }: SectionLabelProps) {
  const Comp = asChild ? Slot : 'p';
  return <Comp data-slot="section-label" className={cn(sectionLabelVariants({ variant }), className)} {...props} />;
}

export { SectionLabel };
export type { SectionLabelProps };
