import type { Meta, StoryObj } from '@storybook/react-vite';
import { Ellipsis, Inbox, ListFilter, Search, X } from 'lucide-react';
import { IconButton } from './icon-button';

// The round button with one icon (the pattern of the stories is described in button.stories.tsx). Its name is always
// given (`label`); the prototype's buttons for the dark theme, „?“ and the bell are not built and are not shown here.
const meta = {
  title: 'components/IconButton',
  component: IconButton,
  args: { label: 'Затвори', icon: X },
} satisfies Meta<typeof IconButton>;

export default meta;
type Story = StoryObj<typeof meta>;

// The three backgrounds, each on the surface it is for: white on the grey page, grey on a white card, none in a pill.
export const Tones: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-4">
      <IconButton {...args} label="Търси" icon={Search} tone="card" />
      <div className="rounded-3xl bg-card p-card">
        <IconButton {...args} label="Затвори" icon={X} tone="secondary" />
      </div>
      <div className="flex items-center gap-1 rounded-full bg-card p-1">
        <IconButton {...args} label="Още действия" icon={Ellipsis} tone="plain" />
      </div>
    </div>
  ),
};

// The red dot on the top right: something new waits behind the button.
export const WithDot: Story = {
  args: { label: 'Входящи', icon: Inbox, dot: true },
};

// A toggle that is on: black, the icon white, aria-pressed="true".
export const Pressed: Story = {
  args: { label: 'Филтри', icon: ListFilter, pressed: true, dot: true },
};

export const Disabled: Story = {
  args: { disabled: true },
};
