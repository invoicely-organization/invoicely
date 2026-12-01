import * as React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from './utils';

// The KPI tile of the prototype (reports/prototype-design-diff.md, section 3 „KPI плочка“ and „„Гореща“ KPI плочка“;
// HTML `.kpi`, `.kpi .lbl`, `.kpi .big`, `.kpi .sub`, `.kpi.hot`, lines 161–176): a white tile of a card's radius with
// a small muted label at the top, the big number (text-kpi, digits of one width) and one small muted line under it.
// `hot` is the orange gradient with white text: the one main number of a screen (the screen keeps it to one).
// The number and the texts come ready from outside: the tile does not count or format.
// With `onClick` the whole tile is one button that filters (as on „Табло“): a toggle with aria-pressed, `pressed` drawing
// the 2 px outline, black on the white tile and white on the hot one (HTML `button.kpi[aria-pressed="true"]` and
// `button.kpi.hot[aria-pressed="true"]`). Without it the tile is not a control and Tab does not reach it.
const kpiTileVariants = cva(
  'flex min-h-34 min-w-0 flex-col gap-1 rounded-3xl px-card py-5 text-left',
  {
    variants: {
      variant: {
        default: 'bg-card text-foreground',
        hot: 'bg-hot text-primary-foreground',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

// The look of the tile as a button: the hover outline, the outline when chosen and the focus ring on the grey canvas.
const asButton = {
  default: { hover: 'hover:inset-shadow-line', pressed: 'inset-shadow-line-pressed' },
  hot: { hover: 'hover:brightness-104', pressed: 'inset-shadow-line-pressed inset-shadow-primary-foreground' },
} as const;

// `pressed` only with `onClick`: a tile that is not a button cannot be chosen.
type KpiTileAction =
  | { readonly onClick?: undefined; readonly pressed?: undefined }
  | {
      /** Makes the whole tile one button (a filter). */
      readonly onClick: React.MouseEventHandler<HTMLButtonElement>;
      /** Whether the filter of the tile is on. */
      readonly pressed?: boolean;
    };

type KpiTileProps = KpiTileAction & {
  /** The small label at the top, e.g. „Чакат мен“. */
  readonly label: React.ReactNode;
  /** The big number, ready to show, e.g. „50“ or „12 480,00 €“. */
  readonly value: React.ReactNode;
  /** The one muted line under the number, e.g. „от 300 фирми“. */
  readonly description?: React.ReactNode;
  readonly variant?: 'default' | 'hot';
  readonly className?: string;
};

function KpiTile({ label, value, description, variant = 'default', onClick, pressed = false, className }: KpiTileProps) {
  // The colour of the label and of the line: muted on the white tile, the white of the text on the hot one.
  const secondaryText = variant === 'hot' ? 'text-primary-foreground' : 'text-muted-foreground';
  const parts = (
    <>
      <span className={cn('text-sm font-semibold', secondaryText)}>{label}</span>
      <span className="mt-auto font-display text-kpi font-bold tracking-num tabular-nums wrap-anywhere">{value}</span>
      {description !== undefined && <span className={cn('text-xs', secondaryText)}>{description}</span>}
    </>
  );
  if (onClick === undefined) {
    return (
      <div data-slot="kpi-tile" className={cn(kpiTileVariants({ variant }), className)}>
        {parts}
      </div>
    );
  }
  const look = asButton[variant];
  return (
    <button
      data-slot="kpi-tile"
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        kpiTileVariants({ variant }),
        'outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-canvas',
        pressed ? look.pressed : look.hover,
        className,
      )}
    >
      {parts}
    </button>
  );
}

// The row of tiles (HTML `.kpis`): on a phone one tile under another; from 768 px (md) all of them in one row, each
// column of the same width, and the grid stretches the tiles of the row to the same height.
function KpiTiles({ className, ...props }: React.ComponentProps<'section'>) {
  return <section data-slot="kpi-tiles" className={cn('grid gap-stack md:auto-cols-fr md:grid-flow-col', className)} {...props} />;
}

export { KpiTile, KpiTiles };
export type { KpiTileProps };
