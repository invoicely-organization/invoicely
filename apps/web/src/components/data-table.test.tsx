// @vitest-environment jsdom
// INV-109: DataTable, the table of every list (ADR-001 §5, §13, §15): К3 (the empty state from `empty`, required), К4
// (the skeleton after 200 ms), К5 (the error with „Опитай пак“ and the number of the request), К7 (the row „Общо“ from
// `totals`), К8 (Enter on a row opens it, as a click) and К9 (the search is the SearchField of INV-215). К6 (the virtual
// list of 250 rows and the next page) and the keyboard and axe of К12 need the layout of a real browser: they are in
// e2e/list-organisms-browser.test.mjs, over the stories of DataTable.
//
// Contract this test assumes: components exports `DataTable` with
//   label: string                       the name of the table for a screen reader
//   columns: { id, header, cell(row), numeric?, total?(totals) }[]
//   rows: readonly Row[] | undefined    undefined while the first page loads
//   rowId(row): string
//   empty: { title: string; action: ReactNode }   required
//   error?: { requestId?: string; onRetry(): void }
//   totals?: Totals                     the sums of the server for the whole filter
//   onRowOpen?(row), onLoadMore?(), hasMore?: boolean
//   search?: { label, clearLabel, onSearch(text) }
// A row that opens is focusable (tabindex 0); the row „Общо“ is the last row of the table.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Button } from './button';
import { DataTable } from './data-table';
import type { DataTableColumn } from './data-table';
import { MoneyCell } from './money-cell';

const NBSP = '\u00a0';
const nb = (text: string) => text.replaceAll(' ', NBSP);

// The texts of the criteria, exactly as written there.
const T = {
  empty: 'Още няма контрагенти', // К3
  add: 'Добави контрагент', // К3
  loadError: 'Не успяхме да заредим данните', // К5
  retry: 'Опитай пак', // К5
  total: 'Общо', // К7
  search: 'Търси контрагент',
  clear: 'Изчисти търсенето',
  noMatch: 'Няма резултати по търсенето', // the proposal of INV-109 (ADR-001 §13: an empty search is not an empty list)
};

interface Row {
  readonly id: string;
  readonly name: string;
  readonly grossCents: number;
}
interface Totals {
  readonly count: number;
  readonly grossCents: number;
}

const COLUMNS: readonly DataTableColumn<Row, Totals>[] = [
  { id: 'name', header: 'Контрагент', cell: (row) => row.name, total: () => T.total },
  {
    id: 'gross',
    header: 'Сума, €',
    numeric: true,
    cell: (row) => <MoneyCell cents={row.grossCents} currency="EUR" columnCurrency="EUR" />,
    total: (totals) => <MoneyCell cents={totals.grossCents} currency="EUR" columnCurrency="EUR" />,
  },
];
const ROWS: readonly Row[] = [
  { id: 'r1', name: 'Фирма А ЕООД', grossCents: 116000 },
  { id: 'r2', name: 'Фирма Б ООД', grossCents: 50 },
];
const EMPTY = { title: T.empty, action: <Button>{T.add}</Button> };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('К3: the empty state', () => {
  test('К3: without rows the table shows the text and the button of `empty` („Още няма контрагенти“, „Добави контрагент“)', () => {
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={[]} rowId={(r) => r.id} empty={EMPTY} />);
    expect(screen.getByText(T.empty)).toBeTruthy();
    expect(screen.getByRole('button', { name: T.add })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('К3: without `empty` DataTable does not compile', () => {
    // @ts-expect-error К3: `empty` (the text and the main action) is required (ADR-001 §13)
    const ui = <DataTable label="Контрагенти" columns={COLUMNS} rows={[]} rowId={(r: Row) => r.id} />;
    expect(ui).toBeTruthy();
  });
});

describe('К4: the skeleton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  test('К4: under 200 ms of loading there is no skeleton', () => {
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={undefined} rowId={(r) => r.id} empty={EMPTY} />);
    act(() => {
      vi.advanceTimersByTime(199);
    });
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  test('К4: over 200 ms the skeleton has the same columns as the table', () => {
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={undefined} rowId={(r) => r.id} empty={EMPTY} />);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    const table = screen.getByRole('table', { name: 'Контрагенти' });
    expect(table.getAttribute('aria-busy')).toBe('true');
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Контрагент', 'Сума, €']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.querySelectorAll('td [data-slot="skeleton"]')).toHaveLength(COLUMNS.length);
  });

  test('К4: the data that comes in under 200 ms is shown with no skeleton before it', () => {
    const { rerender } = render(<DataTable label="Контрагенти" columns={COLUMNS} rows={undefined} rowId={(r) => r.id} empty={EMPTY} />);
    act(() => {
      vi.advanceTimersByTime(150);
    });
    rerender(<DataTable label="Контрагенти" columns={COLUMNS} rows={ROWS} rowId={(r) => r.id} empty={EMPTY} />);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.getByText('Фирма А ЕООД')).toBeTruthy();
  });
});

describe('К5: the error', () => {
  test('К5: a failed request shows „Не успяхме да заредим данните“, „Опитай пак“ and the number of the request; „Опитай пак“ asks again', () => {
    const onRetry = vi.fn();
    render(
      <DataTable
        label="Контрагенти"
        columns={COLUMNS}
        rows={undefined}
        rowId={(r) => r.id}
        empty={EMPTY}
        error={{ requestId: 'req-7f3a91', onRetry }}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(T.loadError)).toBeTruthy();
    expect(alert.textContent).toContain('req-7f3a91');
    fireEvent.click(within(alert).getByRole('button', { name: T.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('К7: the row „Общо“', () => {
  test('К7: with `totals` the last row is „Общо“ with the sums of `totals`, though only the first page is loaded', () => {
    // The first page: two rows of 1 160,00 and 0,50; the server counts 214 rows of 22 118,40 in the filter.
    render(
      <DataTable
        label="Контрагенти"
        columns={COLUMNS}
        rows={ROWS}
        rowId={(r) => r.id}
        empty={EMPTY}
        totals={{ count: 214, grossCents: 2211840 }}
        hasMore
        onLoadMore={() => undefined}
      />,
    );
    const rows = screen.getAllByRole('row');
    const last = rows.at(-1);
    if (last === undefined) throw new Error('no rows');
    expect(within(last).getByText(T.total)).toBeTruthy();
    expect(last.textContent).toContain(nb('22 118,40'));
    // К7: "Таблицата не събира редовете": 1 160,00 + 0,50 is nowhere.
    expect(document.body.textContent).not.toContain(nb('1 160,50'));
  });

  test('К7: without `totals` there is no row „Общо“', () => {
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={ROWS} rowId={(r) => r.id} empty={EMPTY} />);
    expect(screen.queryByText(T.total)).toBeNull();
  });
});

describe('К6, К12: a long list for a screen reader', () => {
  test('К6, К12: over 100 rows the table says how many rows it has and every drawn row its place, „Общо“ the last', () => {
    const many: Row[] = Array.from({ length: 150 }, (_, i) => ({ id: `m${i}`, name: `Контрагент ${i + 1}`, grossCents: 100 }));
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={many} rowId={(r) => r.id} empty={EMPTY} totals={{ count: 150, grossCents: 15000 }} />);
    const table = screen.getByRole('table', { name: 'Контрагенти' });
    expect(table.getAttribute('aria-rowcount')).toBe('152');
    const rows = within(table).getAllByRole('row');
    expect(rows.length).toBeLessThan(many.length);
    expect(rows[0]?.getAttribute('aria-rowindex')).toBe('1');
    const drawn = rows.slice(1, -1).map((row) => Number(row.getAttribute('aria-rowindex')));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((index, i) => index >= 2 && index <= 151 && (i === 0 || index === (drawn[i - 1] ?? 0) + 1))).toBe(true);
    expect(rows.at(-1)?.getAttribute('aria-rowindex')).toBe('152');
    expect(rows.at(-1)?.textContent).toContain(T.total);
  });
});

describe('К8: a row opens with a click and with Enter', () => {
  test('К8: with the focus on a row, Enter calls `onRowOpen` with the same row as a click', () => {
    const onRowOpen = vi.fn();
    render(<DataTable label="Контрагенти" columns={COLUMNS} rows={ROWS} rowId={(r) => r.id} empty={EMPTY} onRowOpen={onRowOpen} />);
    const row = screen.getByText('Фирма Б ООД').closest('tr');
    if (row === null) throw new Error('no row');
    expect(row.tabIndex).toBe(0);
    fireEvent.click(row);
    row.focus();
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onRowOpen).toHaveBeenCalledTimes(2);
    expect(onRowOpen.mock.calls[0]?.[0]).toBe(ROWS[1]);
    expect(onRowOpen.mock.calls[1]?.[0]).toBe(ROWS[1]);
  });

  test('К8: the header and the row „Общо“ do not open', () => {
    const onRowOpen = vi.fn();
    render(
      <DataTable
        label="Контрагенти"
        columns={COLUMNS}
        rows={ROWS}
        rowId={(r) => r.id}
        empty={EMPTY}
        totals={{ count: 2, grossCents: 116050 }}
        onRowOpen={onRowOpen}
      />,
    );
    const [head] = screen.getAllByRole('row');
    const total = screen.getByText(T.total).closest('tr');
    for (const row of [head, total]) {
      if (!row) throw new Error('no row');
      fireEvent.click(row);
      fireEvent.keyDown(row, { key: 'Enter' });
    }
    expect(onRowOpen).not.toHaveBeenCalled();
  });
});

describe('К9: the search is SearchField of INV-215', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  test('К9: the search field of a list is SearchField: it searches 300 ms after the last letter, the clear button at once with ""', () => {
    const onSearch = vi.fn();
    render(
      <DataTable
        label="Контрагенти"
        columns={COLUMNS}
        rows={ROWS}
        rowId={(r) => r.id}
        empty={EMPTY}
        search={{ label: T.search, clearLabel: T.clear, onSearch }}
      />,
    );
    const field = screen.getByRole('searchbox', { name: T.search });
    expect(field.closest('[data-slot="search-field"]')).not.toBeNull();
    fireEvent.change(field, { target: { value: 'фирма' } });
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(onSearch).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onSearch).toHaveBeenLastCalledWith('фирма');
    fireEvent.click(screen.getByRole('button', { name: T.clear }));
    expect(onSearch).toHaveBeenLastCalledWith('');
  });

  test('К9: a search with no match says „Няма резултати по търсенето“, not the empty state of `empty`', () => {
    const onSearch = vi.fn();
    const { rerender } = render(
      <DataTable label="Контрагенти" columns={COLUMNS} rows={ROWS} rowId={(r) => r.id} empty={EMPTY} search={{ label: T.search, clearLabel: T.clear, onSearch }} />,
    );
    fireEvent.change(screen.getByRole('searchbox', { name: T.search }), { target: { value: 'няма такъв' } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    rerender(
      <DataTable label="Контрагенти" columns={COLUMNS} rows={[]} rowId={(r) => r.id} empty={EMPTY} search={{ label: T.search, clearLabel: T.clear, onSearch }} />,
    );
    expect(screen.getByText(T.noMatch)).toBeTruthy();
    expect(screen.queryByText(T.empty)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: T.clear }));
    expect(screen.getByText(T.empty)).toBeTruthy(); // an empty search: the list itself is empty
  });
});
