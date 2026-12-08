import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flexRender, tableFeatures, useTable, type ColumnDef, type RowData } from '@tanstack/react-table';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { Card, CardContent } from '../ui/card';
import { SearchField } from '../ui/search-field';
import { Skeleton } from '../ui/skeleton';
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../ui/table';
import { cn } from '../ui/utils';
import { PageState } from './page-state';
import { t } from '../../i18n/t';

// ADR-001 §13: the skeleton comes after 200 ms, so a quick answer does not flash.
const SKELETON_AFTER_MS = 200;
const SKELETON_ROWS = 5;
// ADR-001 §15: a list of more than 100 rows draws only the rows near the screen (TanStack Virtual).
const VIRTUAL_FROM = 101;
// The height of a row before it is measured (a cell has 16px above and below one line of text, and the line under it).
const ROW_HEIGHT = 54;
const OVERSCAN = 8;
// The next page is asked for when the last drawn row is this near the end of the loaded ones.
const LOAD_AHEAD = 20;

const features = tableFeatures({});

export interface DataTableColumn<TRow extends RowData, TTotals = never> {
  readonly id: string;
  readonly header: string;
  readonly cell: (row: TRow) => ReactNode;
  /** A number or a sum: on the right, with digits of one width (ADR-001 §7). */
  readonly numeric?: boolean;
  /** What the row „Общо“ shows in this column, from `totals` of the server (ADR-001 §5); the first column without it
   * says „Общо“. */
  readonly total?: (totals: TTotals) => ReactNode;
}

export interface DataTableEmpty {
  /** What the list is and how it fills up, e.g. „Още няма контрагенти“. */
  readonly title: string;
  /** The main action, e.g. the button „Добави контрагент“. */
  readonly action: ReactNode;
}

export interface DataTableError {
  /** The number of the request, by which support finds it in the logs (ADR-001 §13). */
  readonly requestId?: string;
  readonly onRetry: () => void;
}

export interface DataTableSearch {
  readonly label: string;
  readonly clearLabel: string;
  readonly onSearch: (text: string) => void;
}

export interface DataTableProps<TRow extends RowData, TTotals = never> {
  /** The name of the table for a screen reader. */
  readonly label: string;
  readonly columns: readonly DataTableColumn<TRow, TTotals>[];
  /** The rows loaded so far, page after page; undefined while the first page loads. */
  readonly rows: readonly TRow[] | undefined;
  readonly rowId: (row: TRow) => string;
  /** Required: the text and the main action of a list with no rows (ADR-001 §13). */
  readonly empty: DataTableEmpty;
  /** The request failed: „Не успяхме да заредим данните“ with „Опитай пак“. */
  readonly error?: DataTableError;
  /** The sums of the server for the whole filter (`totals`), shown in the last row „Общо“. */
  readonly totals?: TTotals;
  /** A row opens with a click and with Enter. */
  readonly onRowOpen?: (row: TRow) => void;
  /** The server has a next page (`nextCursor`): it is asked for with `onLoadMore` when the end is near. */
  readonly hasMore?: boolean;
  readonly onLoadMore?: () => void;
  /** The search of the list: the SearchField of shared/ui over the table. */
  readonly search?: DataTableSearch;
}

// True once the loading has lasted SKELETON_AFTER_MS.
function useSlow(loading: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!loading) return undefined;
    const timer = setTimeout(() => setSlow(true), SKELETON_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  return slow;
}

// INV-109: the table of every list (ADR-001 §2, §5, §13, §15), on TanStack Table, in a white card as on „Документи“
// (D1-dokumenti.png). The columns are described, not drawn: a number is on the right with digits of one width. The four
// states: the skeleton of the same columns after 200 ms (К4), the error with „Опитай пак“ and the number of the request
// (К5), the empty state from `empty` (К3), or „Няма резултати по търсенето“ while a search is on, and the rows. Over 100 rows only those near the screen are drawn, and the end
// near asks for the next page once (К6). The row „Общо“ shows `totals` of the server and never adds the rows itself
// (К7). A row opens with a click and with Enter (К8). The search is SearchField (К9).
export function DataTable<TRow extends RowData, TTotals = never>(props: DataTableProps<TRow, TTotals>) {
  const { label, columns, rows, rowId, empty, error, totals, onRowOpen, hasMore = false, onLoadMore, search } = props;
  const slow = useSlow(rows === undefined && error === undefined);
  // The text of the search the list shows: with one, no rows mean no match, not an empty list.
  const [searched, setSearched] = useState('');
  const data = useMemo(() => [...(rows ?? [])], [rows]);
  const defs = useMemo(
    () =>
      columns.map(
        (column): ColumnDef<typeof features, TRow, unknown> => ({
          id: column.id,
          header: () => column.header,
          cell: ({ row }) => column.cell(row.original),
        }),
      ),
    [columns],
  );
  const table = useTable({ features, columns: defs, data, getRowId: (row: TRow) => rowId(row) });
  const tableRows = table.getRowModel().rows;

  // The rows of the table are measured from the top of the page, which scrolls (the window).
  const tableRef = useRef<HTMLTableElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body !== null) setScrollMargin(body.getBoundingClientRect().top + window.scrollY);
  });
  const virtualizer = useWindowVirtualizer({
    count: tableRows.length,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
    scrollMargin,
  });
  const virtual = tableRows.length >= VIRTUAL_FROM;
  const items = virtualizer.getVirtualItems();
  const first = items[0];
  const last = items.at(-1);
  const before = virtual && first !== undefined ? first.start - scrollMargin : 0;
  const after = virtual && last !== undefined ? virtualizer.getTotalSize() - (last.end - scrollMargin) : 0;
  const drawn = virtual ? items.flatMap((item) => tableRows.slice(item.index, item.index + 1)) : tableRows;

  // The empty rows in the place of those not drawn (theme.css `virtual-before`, `virtual-after`).
  useLayoutEffect(() => {
    tableRef.current?.style.setProperty('--virtual-before', `${before}px`);
    tableRef.current?.style.setProperty('--virtual-after', `${after}px`);
  });

  // К6: the next page once per page, when the last drawn row is near the end of the loaded ones.
  const askedAt = useRef(-1);
  const lastIndex = last?.index ?? -1;
  useEffect(() => {
    if (!hasMore || onLoadMore === undefined || tableRows.length === 0) return;
    if (lastIndex < tableRows.length - 1 - LOAD_AHEAD || askedAt.current === tableRows.length) return;
    askedAt.current = tableRows.length;
    onLoadMore();
  }, [hasMore, onLoadMore, lastIndex, tableRows.length]);

  // Over 100 rows some rows are not in the DOM, so every row says its place: the header 1, the rows from 2, „Общо“ last.
  const head = (
    <TableHeader>
      <TableRow className="hover:bg-transparent" aria-rowindex={virtual ? 1 : undefined}>
        {columns.map((column) => (
          <TableHead key={column.id} className={cn(column.numeric && 'text-right')}>
            {column.header}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
  );

  let body: ReactNode;
  if (error !== undefined) {
    const { requestId, onRetry } = error;
    body = <PageState kind="error" title={t('dataTable.loadError')} onRetry={onRetry} {...(requestId === undefined ? {} : { requestId })} />;
  } else if (rows === undefined) {
    body = slow ? (
      <Card>
        <CardContent>
          <Table aria-label={label} aria-busy="true">
            {head}
            <TableBody>
              {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <TableRow key={i} className="hover:bg-transparent">
                  {columns.map((column) => (
                    <TableCell key={column.id}>
                      <Skeleton className={cn('h-4', column.numeric ? 'ml-auto w-16' : 'w-3/4')} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    ) : null;
  } else if (rows.length === 0 && searched.trim() !== '') {
    body = <PageState kind="empty" title={t('dataTable.noMatch')} />;
  } else if (rows.length === 0) {
    body = <PageState kind="empty" title={empty.title} action={empty.action} />;
  } else {
    const open = (row: TRow) => onRowOpen?.(row);
    const onKeyDown = (row: TRow) => (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
      event.preventDefault();
      open(row);
    };
    body = (
      <Card>
        <CardContent>
          <Table ref={tableRef} aria-label={label} aria-rowcount={virtual ? tableRows.length + 1 + (totals === undefined ? 0 : 1) : undefined}>
            {head}
            <TableBody ref={bodyRef}>
              {virtual && before > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} className="virtual-before p-0" />
                </tr>
              )}
              {drawn.map((row) => (
                <TableRow
                  key={row.id}
                  ref={virtual ? virtualizer.measureElement : undefined}
                  data-index={row.index}
                  data-row-id={row.id}
                  aria-rowindex={virtual ? row.index + 2 : undefined}
                  tabIndex={onRowOpen === undefined ? undefined : 0}
                  className={cn(
                    onRowOpen !== undefined &&
                      'cursor-pointer outline-none focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  )}
                  onClick={onRowOpen === undefined ? undefined : () => open(row.original)}
                  onKeyDown={onRowOpen === undefined ? undefined : onKeyDown(row.original)}
                >
                  {row.getAllCells().map((cell, i) => (
                    <TableCell key={cell.id} className={cn(columns[i]?.numeric && 'text-right')}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {virtual && after > 0 && (
                <tr aria-hidden="true">
                  <td colSpan={columns.length} className="virtual-after p-0" />
                </tr>
              )}
            </TableBody>
            {totals !== undefined && (
              <TableFooter>
                <TableRow className="hover:bg-transparent" aria-rowindex={virtual ? tableRows.length + 2 : undefined}>
                  {columns.map((column, i) => (
                    <TableCell key={column.id} className={cn(column.numeric && 'text-right')}>
                      {column.total === undefined ? i === 0 && t('dataTable.total') : column.total(totals)}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </CardContent>
      </Card>
    );
  }

  if (search === undefined) return body;
  return (
    <div className="flex flex-col gap-stack">
      <div className="flex justify-end">
        <SearchField
          label={search.label}
          clearLabel={search.clearLabel}
          onSearch={(text) => {
            setSearched(text);
            search.onSearch(text);
          }}
        />
      </div>
      {body}
    </div>
  );
}
