import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

// The floating panel, opened by the pill „Всички фирми“ as in А1 (A1-tablo--menyu-za-firma.png; the pattern is
// described in button.stories.tsx): closed, open under the left edge and under the right edge of its button, and with
// content higher than the panel. The list of the firms in it is INV-90; here the panel holds placeholder rows.
const meta = {
  title: 'components/Popover',
  component: Popover,
} satisfies Meta<typeof Popover>;

export default meta;
type Story = StoryObj<typeof meta>;

function FirmMenu(props: { readonly align: 'start' | 'end'; readonly defaultOpen?: boolean; readonly children: ReactNode }) {
  return (
    <div className={props.align === 'start' ? 'flex' : 'flex justify-end'}>
      <Popover defaultOpen={props.defaultOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline">
            Всички фирми
            <ChevronDown aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent label="Избери фирма" align={props.align}>
          {props.children}
        </PopoverContent>
      </Popover>
    </div>
  );
}

// Placeholder rows, each a button, as the rows of the firms will be.
function Rows(props: { readonly names: readonly string[] }) {
  return (
    <ul className="grid gap-0.5">
      {props.names.map((name) => (
        <li key={name}>
          <Button variant="ghost" className="w-full justify-start">
            {name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

const FEW = ['Мазо Трейд ООД', 'Баланс Консулт ООД', 'Атлас Строй ООД'];
const MANY = Array.from({ length: 24 }, (_, i) => `Фирма ${i + 1} ЕООД`);

export const Closed: Story = {
  render: () => (
    <FirmMenu align="start">
      <Rows names={FEW} />
    </FirmMenu>
  ),
};

export const OpenLeft: Story = {
  render: () => (
    <FirmMenu align="start" defaultOpen>
      <Rows names={FEW} />
    </FirmMenu>
  ),
};

export const OpenRight: Story = {
  render: () => (
    <FirmMenu align="end" defaultOpen>
      <Rows names={FEW} />
    </FirmMenu>
  ),
};

// Higher than the panel: the panel keeps its height and the rows scroll inside it.
export const LongContent: Story = {
  render: () => (
    <FirmMenu align="start" defaultOpen>
      <Rows names={MANY} />
    </FirmMenu>
  ),
};
