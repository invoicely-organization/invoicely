import type { Meta, StoryObj } from '@storybook/react-vite';
import { DetailsSummary, SummaryValue } from './details-summary';

const meta = {
  title: 'components/DetailsSummary',
  component: DetailsSummary,
  args: {
    label: 'Детайли',
    changeLabel: 'Промени вид, код, мярка',
    onChange: () => undefined,
    parts: [],
  },
} satisfies Meta<typeof DetailsSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

// The collapsed details of „Нов продукт или услуга“: each part names its value.
export const NamedValues: Story = {
  args: {
    parts: [
      <SummaryValue key="kind" label="вид" value="услуга" />,
      <SummaryValue key="code" label="код" value="3" />,
      <SummaryValue key="unit" label="мярка" value="час" />,
    ],
  },
};

// The collapsed details of a counterparty: parts that are plain text.
export const PlainParts: Story = {
  args: {
    changeLabel: 'Промени латиница, сметки, свързано лице',
    parts: ['без име на латиница', 'без банкови сметки', 'не е свързано лице'],
  },
};
