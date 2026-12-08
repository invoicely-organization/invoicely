import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { FirmPill } from './firm-pill';

// The pill of the chosen firm (the pattern of the stories is described in button.stories.tsx). The list of the firms
// that it opens comes with INV-90; here a click only flips aria-expanded.
const meta = {
  title: 'components/FirmPill',
  component: FirmPill,
  args: { firmName: 'Фирма А ЕООД', noFirmText: 'Всички фирми', expanded: false },
} satisfies Meta<typeof FirmPill>;

export default meta;
type Story = StoryObj<typeof meta>;

function Toggling(props: { readonly firmName: string | null; readonly noFirmText: string }) {
  const [open, setOpen] = useState(false);
  return <FirmPill firmName={props.firmName} noFirmText={props.noFirmText} expanded={open} onClick={() => setOpen((value) => !value)} />;
}

// A chosen firm: its square, its name and the arrow.
export const WithFirm: Story = {
  render: (args) => <Toggling firmName={args.firmName} noFirmText={args.noFirmText} />,
};

// No firm chosen: only the text, no square.
export const AllFirms: Story = {
  args: { firmName: null },
};

// A name longer than the pill: cut with „…“, read whole, shown whole on hover.
export const LongName: Story = {
  args: { firmName: 'Много Дълго Име На Една Тестова Фирма За Проверка ЕООД' },
};

// The list of the firms is open.
export const Open: Story = {
  args: { expanded: true },
};
