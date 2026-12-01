import * as React from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { cn } from './utils';

// The body of a table whose list can pass 100 rows (ADR-001 §15: "Списък, който може да мине 100 реда ... е виртуален
// с TanStack Virtual. Данните идват на страници по 100; следващата страница се тегли при доближаване до края"). The
// page itself scrolls, as on „Табло“ (A1-tablo.png: the list of the firms is the bottom of the page): only the rows
// near the window are in the document, between two empty rows that keep the height of the others, so the table keeps
// its columns and a screen reader still reads a table. Each row is measured, so rows of different heights (a long
// name on a phone) do not overlap. `onNearEnd` is called when the rows within `nearEnd` of the last one are drawn: the
// place to load the next page. The rows come from outside (`renderRow` gives a <TableRow>), with the ref and the index
// it is measured by.
interface VirtualRowProps {
  readonly ref: (element: Element | null) => void;
  readonly 'data-index': number;
}

interface VirtualTableBodyProps<Item> {
  readonly items: readonly Item[];
  readonly rowKey: (item: Item) => string;
  readonly renderRow: (item: Item, row: VirtualRowProps) => React.ReactNode;
  /** The number of columns, for the two empty rows. */
  readonly columns: number;
  /** The height of a row before it is measured, in px. */
  readonly estimateRowHeight?: number;
  readonly onNearEnd?: () => void;
  readonly nearEnd?: number;
  readonly className?: string;
}

// A row of the prototype's table is about 68 px high (A1-tablo.png); 20 rows more on each side keep a fast scroll from
// showing empty space, and a list of up to 20 rows below the window is in the page whole.
const ROW_HEIGHT = 68;
const OVERSCAN = 20;

function VirtualTableBody<Item>({
  items,
  rowKey,
  renderRow,
  columns,
  estimateRowHeight = ROW_HEIGHT,
  onNearEnd,
  nearEnd = 20,
  className,
}: VirtualTableBodyProps<Item>) {
  const body = React.useRef<HTMLTableSectionElement>(null);
  // Where the body starts on the page: the rows above the window are counted from there.
  const [scrollMargin, setScrollMargin] = React.useState(0);
  React.useLayoutEffect(() => {
    const top = (body.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    if (Math.abs(top - scrollMargin) >= 1) setScrollMargin(top);
  });

  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => estimateRowHeight,
    overscan: OVERSCAN,
    scrollMargin,
    getItemKey: (index) => {
      const item = items[index];
      return item === undefined ? index : rowKey(item);
    },
  });
  const rows = virtualizer.getVirtualItems();
  const first = rows[0];
  const last = rows.at(-1);
  const before = first === undefined ? 0 : first.start - scrollMargin;
  const after = last === undefined ? 0 : virtualizer.getTotalSize() - (last.end - scrollMargin);

  const lastIndex = last?.index ?? -1;
  React.useEffect(() => {
    if (onNearEnd !== undefined && items.length > 0 && lastIndex >= items.length - 1 - nearEnd) onNearEnd();
  }, [onNearEnd, items.length, lastIndex, nearEnd]);

  return (
    <tbody ref={body} data-slot="virtual-table-body" className={cn('[&_tr:last-child]:border-0', className)}>
      {before > 0 && (
        <tr aria-hidden="true">
          <td colSpan={columns} className="p-0" style={{ height: before }} />
        </tr>
      )}
      {rows.map((row) => {
        const item = items[row.index];
        return item === undefined ? null : (
          <React.Fragment key={row.key}>{renderRow(item, { ref: virtualizer.measureElement, 'data-index': row.index })}</React.Fragment>
        );
      })}
      {after > 0 && (
        <tr aria-hidden="true">
          <td colSpan={columns} className="p-0" style={{ height: after }} />
        </tr>
      )}
    </tbody>
  );
}

export { VirtualTableBody };
export type { VirtualRowProps, VirtualTableBodyProps };
