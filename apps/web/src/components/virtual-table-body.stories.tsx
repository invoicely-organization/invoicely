import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from './badge';
import { Card } from './card';
import { Table, TableCell, TableHead, TableHeader, TableRow } from './table';
import { VirtualTableBody } from './virtual-table-body';

// The body of a long table (the pattern of the stories is described in button.stories.tsx): 300 made-up firms, as on
// „Табло“ (A1-tablo.png, the list of the firms), of which only the rows near the window are in the page; the page
// scrolls. In the app the rows are the screen's; here plain ones.
const meta = {
  title: 'components/VirtualTableBody',
  component: VirtualTableBody,
} satisfies Meta<typeof VirtualTableBody>;

export default meta;
type Story = StoryObj;

interface Firm {
  readonly id: string;
  readonly name: string;
  readonly eik: string;
}

const firms: readonly Firm[] = Array.from({ length: 300 }, (_, i) => ({
  id: `firm-${String(i + 1)}`,
  name: `Тестова фирма ${String(i + 1)} ЕООД`,
  eik: String(999000000 + i),
}));

export const ThreeHundredRows: Story = {
  render: () => (
    <Card className="max-w-content">
      <Table aria-label="Всички фирми">
        <TableHeader>
          <TableRow>
            <TableHead>Фирма</TableHead>
            <TableHead>Какво остава</TableHead>
          </TableRow>
        </TableHeader>
        <VirtualTableBody
          items={firms}
          rowKey={(f) => f.id}
          columns={2}
          renderRow={(f, row) => (
            <TableRow {...row}>
              <TableCell>
                <div className="font-semibold">{f.name}</div>
                <div className="font-mono text-xs text-muted-foreground">ЕИК {f.eik}</div>
              </TableCell>
              <TableCell>
                <Badge variant="success">наред</Badge>
              </TableCell>
            </TableRow>
          )}
        />
      </Table>
    </Card>
  ),
};
