import { cn } from './utils';

// The colours of the firms, written out in full: Tailwind makes a class only when it finds its whole name in a file.
const FIRM_COLORS = ['bg-firm-1', 'bg-firm-2', 'bg-firm-3', 'bg-firm-4', 'bg-firm-5', 'bg-firm-6', 'bg-firm-7', 'bg-firm-8'] as const;

type FirmColorClass = (typeof FIRM_COLORS)[number];

// The colour of a firm from its name, by the rule of the prototype (invoicly-ui src/app/shell/firmColor.ts): the code
// points of the name summed modulo 8 pick one of the eight colours, so the same name always has the same colour.
function firmColorClass(name: string): FirmColorClass {
  let sum = 0;
  for (const ch of name) sum = (sum + (ch.codePointAt(0) ?? 0)) % FIRM_COLORS.length;
  return FIRM_COLORS[sum] ?? FIRM_COLORS[0];
}

// The small square of a firm (invoicly-ui src/ui/FirmDot, `.fdot`): 12 px with rounded corners, next to the firm's
// name. It is decoration: the name next to it carries the meaning.
interface FirmDotProps {
  /** The name of the firm; it decides the colour. */
  readonly name: string;
  readonly className?: string;
}

function FirmDot({ name, className }: FirmDotProps) {
  return <span data-slot="firm-dot" aria-hidden="true" className={cn('inline-block size-3 shrink-0 rounded-xs', firmColorClass(name), className)} />;
}

export { FirmDot, firmColorClass };
export type { FirmColorClass, FirmDotProps };
