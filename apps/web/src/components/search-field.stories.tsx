import type { Meta, StoryObj } from '@storybook/react-vite';
import { SearchField } from './search-field';

// The search field („Търси фирма или ЕИК“): empty, and with a text and the clear button (the pattern is described
// in button.stories.tsx). The texts come from the screen; these are the ones of the list of the companies.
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
