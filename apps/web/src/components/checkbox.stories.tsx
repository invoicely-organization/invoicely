import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox, TableCheckbox } from './checkbox';

// A yes-or-no setting of a form, the box with its text („Има служители“ on „Данни на фирмата“). One story for
// each state a form can show, side by side.
const meta = {
  title: 'components/Checkbox',
  component: Checkbox,
  args: { label: 'Има служители' },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

const column = 'flex flex-col gap-3';

export const States: Story = {
  render: (args) => (
    <div className={column}>
      <Checkbox {...args} defaultChecked />
      <Checkbox {...args} label="Без служители" />
      <Checkbox {...args} label="Само за четене" defaultChecked disabled />
    </div>
  ),
};

// The boxes of a table („Хора и достъп“): on, off, locked (dimmed) and only showing (an invitation).
export const InATable: Story = {
  render: () => (
    <div className="flex gap-2">
      <TableCheckbox label="Петър Иванов: Петров Строй ЕООД" defaultChecked />
      <TableCheckbox label="Петър Иванов: Бяла Роза ЕООД" />
      <TableCheckbox label="Елена Колева: Бяла Роза ЕООД" defaultChecked disabled dim />
      <TableCheckbox label="georgi@alenmak.test: Ален Мак АД" checked disabled readOnly />
    </div>
  ),
};
