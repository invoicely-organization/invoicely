import type { Meta, StoryObj } from '@storybook/react-vite';
import { FirmDot, firmColorClass } from './firm-dot';

// The square of a firm (the pattern of the stories is described in button.stories.tsx). The colour comes from the name.
const meta = {
  title: 'components/FirmDot',
  component: FirmDot,
  args: { name: 'Фирма А ЕООД' },
} satisfies Meta<typeof FirmDot>;

export default meta;
type Story = StoryObj<typeof meta>;

// Eight made-up firms whose names give the eight colours, in order.
const EIGHT_FIRMS = [
  'Баланс Консулт ООД',
  'Фирма Б ООД',
  'Искър Енерджи АД',
  'Родопа Фудс ООД',
  'Странджа Мед ЕООД',
  'Фирма А ЕООД',
  'Орбит Студио ЕООД',
  'Бук Пак ООД',
] as const;

export const Colors: Story = {
  render: () => (
    <ul className="flex flex-col gap-2">
      {EIGHT_FIRMS.map((name) => (
        <li key={name} className="flex items-center gap-2">
          <FirmDot name={name} />
          <span className="font-semibold">{name}</span>
          <span className="font-mono text-xs text-muted-foreground">{firmColorClass(name)}</span>
        </li>
      ))}
    </ul>
  ),
};
