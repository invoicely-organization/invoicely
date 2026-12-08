import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NavPill, NavPills } from './nav-pills';

// The menu as a row of pills (the pattern of the stories is described in button.stories.tsx). The points here are an
// example; the menu of the app and its points come with INV-109. In the app a point is a router Link
// (`<NavPill asChild current><Link to="…">…</Link></NavPill>`); here a plain <a>.
const meta = {
  title: 'components/NavPills',
  component: NavPills,
  args: { label: 'Меню на фирмата' },
} satisfies Meta<typeof NavPills>;

export default meta;
type Story = StoryObj<typeof meta>;

const LINKS = [
  { label: 'Табло', href: '#dashboard' },
  { label: 'Задачи', href: '#tasks' },
  { label: 'Документи', href: '#documents' },
  { label: 'Продажби', href: '#sales' },
] as const;

// „Още“ is a button: it opens a panel (INV-109), so it carries aria-expanded; here it only flips it.
function MenuWithMore(props: { readonly label: string; readonly current: string }) {
  const [open, setOpen] = useState(false);
  return (
    <NavPills label={props.label}>
      {LINKS.map((link) => (
        <NavPill key={link.href} asChild current={link.label === props.current}>
          <a href={link.href}>{link.label}</a>
        </NavPill>
      ))}
      <NavPill expanded={open} onClick={() => setOpen((value) => !value)}>
        Още
      </NavPill>
    </NavPills>
  );
}

// Five points, the current one „Задачи“.
export const WithCurrent: Story = {
  render: (args) => <MenuWithMore label={args.label} current="Задачи" />,
};

// The point „Още“ is a button that opens a panel: Enter and Space work it, aria-expanded follows.
export const WithButton: Story = {
  render: (args) => <MenuWithMore label={args.label} current="Табло" />,
};

// A phone: the points do not fit, so the pill scrolls inside itself; the current point „Продажби“ is brought into sight.
export const Narrow: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: (args) => <MenuWithMore label={args.label} current="Продажби" />,
};
