import type { Meta, StoryObj } from '@storybook/react-vite';
import { AiLine } from './ai-line';

// The AI line (the pattern is described in button.stories.tsx), with the words of С3 „Провери“
// (S3-proveri-razpoznatoto.png): what the AI decided about the document, under its summary.
const meta = {
  title: 'components/AiLine',
  component: AiLine,
  args: { children: 'AI: фирмата е получател, значи е разход' },
} satisfies Meta<typeof AiLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Short: Story = {};

// Longer than its column: the text wraps under its own start, the spark stays on the first line.
export const Long: Story = {
  args: {
    children:
      'Ще го осчетоводи като „Разходи за материали“ с право на данъчен кредит, както предишната фактура на същия доставчик.',
  },
  render: (args) => (
    <div className="max-w-xs">
      <AiLine {...args} />
    </div>
  ),
};

// The two lines of С3, one under the other in the stack of the screen.
export const TwoLines: Story = {
  render: () => (
    <div className="grid max-w-sm gap-3">
      <AiLine>AI: фирмата е получател, значи е разход</AiLine>
      <AiLine>Ще го осчетоводи като „Разходи за материали“ с право на данъчен кредит.</AiLine>
    </div>
  ),
};
