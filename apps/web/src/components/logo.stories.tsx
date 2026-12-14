import type { Meta, StoryObj } from '@storybook/react-vite';
import { Logo } from './logo';

// The logo of the top part (the pattern of the stories is described in button.stories.tsx). In the app the link is a
// router Link (`<Logo asChild><Link to="/">…</Link></Logo>`); here a plain <a>.
const meta = {
  title: 'components/Logo',
  component: Logo,
  args: { children: 'Invoicely' },
} satisfies Meta<typeof Logo>;

export default meta;
type Story = StoryObj<typeof meta>;

// With an address: a link to the list of the companies, reached by Tab.
export const AsLink: Story = {
  render: ({ children, ...args }) => (
    <Logo {...args} asChild>
      <a href="#companies">{children}</a>
    </Logo>
  ),
};

// Without an address: plain text (the screens before the login).
export const Text: Story = {};

// The smaller text and the narrower padding.
export const Compact: Story = {
  args: { compact: true },
};
