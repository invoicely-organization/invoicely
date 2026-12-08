import type { Meta, StoryObj } from '@storybook/react-vite';
import { AiBox } from './ai-box';
import { Button } from './button';

// The AI box (the pattern is described in button.stories.tsx), with the signals of Д2 „Документ“
// (D2-dokument--signal-neobichayna-suma.png, D2-dokument--signal-nared-e.png). A finding is accepted with „Наред е“,
// which asks „Защо е наред?“ (the words of INV-84); the screen gives the buttons.
const meta = {
  title: 'components/AiBox',
  component: AiBox,
  args: {
    title: 'AI: Необичайна сума',
    level: 2,
    children: 'Сумата е 3 пъти над обичайната за този доставчик.',
  },
} satisfies Meta<typeof AiBox>;

export default meta;
type Story = StoryObj<typeof meta>;

const column = 'max-w-xl';

function Actions() {
  return (
    <>
      <Button>Наред е</Button>
      <Button variant="outline">Защо е наред?</Button>
    </>
  );
}

export const Default: Story = {
  render: (args) => (
    <div className={column}>
      <AiBox {...args} />
    </div>
  ),
};

export const Signal: Story = {
  args: {
    variant: 'signal',
    title: 'AI: Възможен дубликат',
    children: 'Същият доставчик, номер и сума като фактурата от 01.10.2026.',
  },
  render: (args) => (
    <div className={column}>
      <AiBox {...args} />
    </div>
  ),
};

export const WithActions: Story = {
  args: { variant: 'signal' },
  render: (args) => (
    <div className={column}>
      <AiBox {...args} actions={<Actions />} />
    </div>
  ),
};

export const WithoutText: Story = {
  args: { title: 'AI: Сумата е 3 пъти над обичайната', children: undefined },
  render: (args) => (
    <div className={column}>
      <AiBox {...args} />
    </div>
  ),
};

// On a phone the buttons go one under the other; the page does not scroll sideways.
export const NarrowScreen: Story = {
  args: { variant: 'signal' },
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: (args) => <AiBox {...args} actions={<Actions />} />,
};
