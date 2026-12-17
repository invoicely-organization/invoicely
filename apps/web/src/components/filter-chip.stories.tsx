import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { FilterChip, type FilterChipProps } from './filter-chip';

// The filter chip: each state on its own, and the filters of Д1 „Документи“ (the pattern is described in
// button.stories.tsx). The stories keep their state as a screen would: a click chooses a chip.
const meta = {
  title: 'components/FilterChip',
  component: FilterChip,
  args: { children: 'Всички' },
} satisfies Meta<typeof FilterChip>;

export default meta;
type Story = StoryObj<typeof meta>;

const row = 'flex flex-wrap items-center gap-1.5';

// One chip that a click chooses or lets go.
function Toggle(props: FilterChipProps) {
  const [pressed, setPressed] = useState(props.pressed ?? false);
  return <FilterChip {...props} pressed={pressed} onClick={() => setPressed((was) => !was)} />;
}

// The filters of Д1, one chosen at a time (D1-dokumenti--filtar-razhodi.png).
const FILTERS = [
  { key: 'all', label: 'Всички', count: 24 },
  { key: 'income', label: 'Приходи', count: 10 },
  { key: 'expense', label: 'Разходи', count: 14 },
  { key: 'awaiting_confirmation', label: 'За потвърждение', count: 24 },
  { key: 'statements', label: 'Извлечения', count: 2 },
] as const;

function Filters(props: { readonly start: (typeof FILTERS)[number]['key'] }) {
  const [chosen, setChosen] = useState<string>(props.start);
  return (
    <div className={row}>
      {FILTERS.map((filter) => (
        <FilterChip key={filter.key} count={filter.count} pressed={chosen === filter.key} onClick={() => setChosen(filter.key)}>
          {filter.label}
        </FilterChip>
      ))}
    </div>
  );
}

export const Default: Story = {
  render: (args) => <Toggle {...args} />,
};

export const WithCount: Story = {
  args: { children: 'Разходи', count: 14 },
  render: (args) => <Toggle {...args} />,
};

export const Selected: Story = {
  render: () => <Filters start="expense" />,
};

// A filter with nothing to show can be switched off; it is faded and takes no click.
export const Disabled: Story = {
  render: () => (
    <div className={row}>
      <FilterChip count={24}>Всички</FilterChip>
      <FilterChip count={0} disabled>
        Извлечения
      </FilterChip>
    </div>
  ),
};

// On a phone the chips go on to a second row; the page does not scroll sideways.
export const NarrowScreen: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: () => <Filters start="all" />,
};
