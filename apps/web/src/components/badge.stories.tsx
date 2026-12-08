import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check } from 'lucide-react';
import { Badge } from './badge';

// The status chip: every variant side by side (the pattern is described in button.stories.tsx).
const meta = {
  title: 'components/Badge',
  component: Badge,
  args: { children: 'Чернова' },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

const row = 'flex flex-wrap items-center gap-2';

export const Variants: Story = {
  render: (args) => (
    <div className={row}>
      <Badge {...args} variant="default">
        Ново
      </Badge>
      <Badge {...args} variant="secondary">
        Чернова
      </Badge>
      <Badge {...args} variant="warning">
        Чака теб
      </Badge>
      <Badge {...args} variant="destructive">
        Просрочено
      </Badge>
      <Badge {...args} variant="success">
        Наред е
      </Badge>
      <Badge {...args} variant="outline">
        Фактура
      </Badge>
    </div>
  ),
};

export const WithIcon: Story = {
  args: { variant: 'success' },
  render: (args) => (
    <Badge {...args}>
      <Check />
      Наред е
    </Badge>
  ),
};
