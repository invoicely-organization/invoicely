import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from '../ui/button';
import { DataTable, type DataTableColumn } from './data-table';
import { MoneyCell } from './money-cell';
import { StatusBadge, type StatusTone } from './status-badge';

// The table of the lists (INV-109; the pattern of the stories is described in shared/ui/button.stories.tsx), with
// made-up contractors as on „Документи“ (D1-dokumenti.png): its four states, a few rows with the row „Общо“ of the
// server, and a long list of 250 rows that asks for more. e2e/list-organisms-browser.test.mjs opens them by name: a row
// that opens writes "#open-<id>" into the address, and `Long` counts the calls for the next page in `data-load-more`.
const meta = {
  title: 'shared/components/DataTable',
  component: DataTable,
} satisfies Meta<typeof DataTable>;

export default meta;
type Story = StoryObj;

interface Row {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
  readonly status: readonly [StatusTone, string];
  readonly grossCents: number;
}
interface Totals {
  readonly grossCents: number;
}

const COLUMNS: readonly DataTableColumn<Row, Totals>[] = [
  { id: 'name', header: 'Контрагент', cell: (row) => row.name },
  { id: 'eik', header: 'ЕИК', cell: (row) => <span className="font-mono">{row.eik}</span> },
  { id: 'status', header: 'Статус', cell: (row) => <StatusBadge tone={row.status[0]} label={row.status[1]} /> },
  {
    id: 'gross',
    header: 'Сума, €',
    numeric: true,
    cell: (row) => <MoneyCell cents={row.grossCents} currency="EUR" columnCurrency="EUR" />,
    total: (totals) => <MoneyCell cents={totals.grossCents} currency="EUR" columnCurrency="EUR" />,
  },
];

const FEW: readonly Row[] = [
  { id: 'r1', name: 'Олимп Спорт ООД', eik: '203456783', status: ['success', 'платена'], grossCents: 288000 },
  { id: 'r2', name: 'Арда Консулт ООД', eik: '204561239', status: ['warning', 'чака плащане'], grossCents: 115200 },
  { id: 'r3', name: 'Лотос Хотелс АД', eik: '205123457', status: ['neutral', 'чернова'], grossCents: 144000 },
  { id: 'r4', name: 'Карпати Тех СРЛ', eik: '204567893', status: ['error', 'анулирана'], grossCents: 180000 },
];
const LONG: readonly Row[] = Array.from({ length: 250 }, (_, i) => ({
  id: `n${i + 1}`,
  name: `Контрагент ${i + 1} ЕООД`,
  eik: String(200000000 + i * 7),
  status: ['neutral', 'чернова'],
  grossCents: (i + 1) * 1250,
}));

const EMPTY = { title: 'Още няма контрагенти', action: <Button>Добави контрагент</Button> };
const opened = (row: Row) => {
  window.location.hash = `open-${row.id}`;
};

// A few rows with the row „Общо“: the sums of the server for the whole filter (here 214 rows), not of these four.
export const Rows: Story = {
  render: () => (
    <DataTable
      label="Контрагенти"
      columns={COLUMNS}
      rows={FEW}
      rowId={(row) => row.id}
      empty={EMPTY}
      totals={{ grossCents: 2211840 }}
      onRowOpen={opened}
      search={{ label: 'Търси контрагент', clearLabel: 'Изчисти търсенето', onSearch: () => undefined }}
    />
  ),
};

export const Empty: Story = {
  render: () => <DataTable label="Контрагенти" columns={COLUMNS} rows={[]} rowId={(row) => row.id} empty={EMPTY} />,
};

// The skeleton of the same columns, after 200 ms.
export const Loading: Story = {
  render: () => <DataTable label="Контрагенти" columns={COLUMNS} rows={undefined} rowId={(row) => row.id} empty={EMPTY} />,
};

export const Failed: Story = {
  render: () => (
    <DataTable
      label="Контрагенти"
      columns={COLUMNS}
      rows={undefined}
      rowId={(row) => row.id}
      empty={EMPTY}
      error={{ requestId: 'req-7f3a91', onRetry: () => undefined }}
    />
  ),
};

function LongList() {
  const [calls, setCalls] = useState(0);
  return (
    <div data-load-more={calls}>
      <DataTable
        label="Контрагенти"
        columns={COLUMNS}
        rows={LONG}
        rowId={(row) => row.id}
        empty={EMPTY}
        onRowOpen={opened}
        hasMore
        onLoadMore={() => setCalls((n) => n + 1)}
      />
    </div>
  );
}

// 250 rows of the first pages, more on the server: only the rows near the screen are drawn, and the end asks once for
// the next page (this story adds no rows, as while the page is on its way).
export const Long: Story = {
  render: () => <LongList />,
};
