import type { Meta, StoryObj } from '@storybook/react-vite';
import { SearchField } from './search-field';

// The search field of А1 („Търси фирма или ЕИК“): empty, and with a text and the clear button (A1-tablo--tarsene.png;
// the pattern is described in button.stories.tsx). The texts come from the screen; these are the ones of А1.
const meta = {
  title: 'components/SearchField',
  component: SearchField,
  args: { label: 'Търси фирма или ЕИК', clearLabel: 'Изчисти търсенето', onSearch: () => undefined },
} satisfies Meta<typeof SearchField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const WithText: Story = {
  args: { defaultValue: 'Мазо' },
};
