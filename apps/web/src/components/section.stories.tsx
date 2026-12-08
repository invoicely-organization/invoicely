import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './button';
import { Section } from './section';

// INV-220: the one frame of a section (ADR-001 §2, правило 2) in its four states (ADR-001 §13). The first loading shows
// its skeleton only after 200 ms.
const meta = {
  title: 'components/Section',
  component: Section,
  args: {
    title: 'Банкови сметки',
    action: <Button variant="outline">Добави сметка</Button>,
    state: { kind: 'data' },
  },
} satisfies Meta<typeof Section>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: { kind: 'loading' } } };

export const Empty: Story = { args: { state: { kind: 'empty', text: 'Още няма банкови сметки' } } };

export const Failed: Story = {
  args: { state: { kind: 'error', text: 'Банковите сметки не се заредиха.', requestId: 'req-01HZX3', onRetry: () => undefined } },
};

export const WithData: Story = {
  args: {
    children: (
      <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
        <li className="px-card py-4">BG21 STSA 9300 0012 3456 78 · Банка ДСК · EUR</li>
        <li className="px-card py-4">BG44 UNCR 7000 1512 3456 78 · УниКредит Булбанк · USD</li>
      </ul>
    ),
  },
};
