import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { KpiTile, KpiTiles } from './kpi-tile';

// The KPI tile (the pattern of the stories is described in button.stories.tsx). The texts are those of „Табло“ in the
// prototype (A1-tablo.png); in the app the numbers come ready from the screen.
const meta = {
  title: 'components/KpiTile',
  component: KpiTile,
  args: { label: 'Спешно', value: '4', description: 'от 300 фирми' },
} satisfies Meta<typeof KpiTile>;

export default meta;
type Story = StoryObj<typeof meta>;

// A lone tile is as wide as one of the three in a row.
const alone = 'grid max-w-sm gap-stack';

// The ordinary tile, with the line under the number and without it.
export const Plain: Story = {
  render: (args) => (
    <div className={alone}>
      <KpiTile {...args} />
      <KpiTile label={args.label} value={args.value} />
    </div>
  ),
};

// The hot tile: the one main number of a screen.
export const Hot: Story = {
  args: { variant: 'hot', label: 'Чакат мен', value: '50', description: 'AI свърши своето, ти потвърждаваш' },
  render: (args) => (
    <div className={alone}>
      <KpiTile {...args} />
    </div>
  ),
};

// A tile with an action is one button that turns its filter on and off: Tab, Enter and Space, aria-pressed.
function Toggle() {
  const [on, setOn] = useState(false);
  return (
    <KpiTile
      label="Чакат мен"
      value="50"
      description="AI свърши своето, ти потвърждаваш"
      pressed={on}
      onClick={() => setOn((value) => !value)}
    />
  );
}

export const AsButton: Story = {
  render: () => (
    <div className={alone}>
      <Toggle />
    </div>
  ),
};

// Chosen: the black outline on the white tile, the white one on the hot tile (A1-tablo--filtar-chakat-men.png).
export const Pressed: Story = {
  render: () => (
    <KpiTiles aria-label="Избрани плочки">
      <KpiTile label="С проблем" value="12" description="сигнал от AI или въпрос" pressed onClick={() => undefined} />
      <KpiTile variant="hot" label="Чакат мен" value="50" description="AI свърши своето, ти потвърждаваш" pressed onClick={() => undefined} />
    </KpiTiles>
  ),
};

// The three tiles of „Табло“: each a filter of the list of firms, one on at a time (a second click turns it off).
function Board() {
  const [filter, setFilter] = useState<string | null>(null);
  const tile = (key: string) => ({
    pressed: filter === key,
    onClick: () => setFilter((value) => (value === key ? null : key)),
  });
  return (
    <KpiTiles aria-label="Фирми по състояние">
      <KpiTile label="Уредени" value="238" description="от 300 фирми" {...tile('done')} />
      <KpiTile variant="hot" label="Чакат мен" value="50" description="AI свърши своето, ти потвърждаваш" {...tile('me')} />
      <KpiTile label="С проблем" value="12" description="сигнал от AI или въпрос" {...tile('problem')} />
    </KpiTiles>
  );
}

export const ThreeInRow: Story = {
  render: () => <Board />,
};

// A phone: the tiles stand one under another.
export const Narrow: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: () => <Board />,
};
