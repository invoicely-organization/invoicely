import type { Meta, StoryObj } from '@storybook/react-vite';

// INV-212: the tokens of the theme that no component uses yet, so that they can be seen (and checked) before the
// components that need them are built: the eight colours of the firms and the "hot" background of a KPI tile.
const meta = {
  title: 'shared/ui/Theme',
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// Written out in full: Tailwind makes a class only when it finds its whole name in a file.
const FIRM_COLORS = [
  'bg-firm-1',
  'bg-firm-2',
  'bg-firm-3',
  'bg-firm-4',
  'bg-firm-5',
  'bg-firm-6',
  'bg-firm-7',
  'bg-firm-8',
] as const;

export const FirmColors: Story = {
  render: () => (
    <ul className="flex flex-wrap gap-2">
      {FIRM_COLORS.map((color) => (
        <li key={color} className="flex items-center gap-2 rounded-full bg-background px-3 py-1.5 font-mono text-xs">
          <span aria-hidden className={`size-3 rounded-xs ${color}`} />
          {color}
        </li>
      ))}
    </ul>
  ),
};

export const Hot: Story = {
  render: () => (
    <div className="bg-hot max-w-popover rounded-3xl p-card text-primary-foreground">
      <p className="text-sm font-medium">За плащане до 14-о число</p>
      <p className="font-display text-kpi font-bold tracking-num">1 240,00 €</p>
      <p className="text-xs">bg-hot</p>
    </div>
  ),
};
