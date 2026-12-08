import type { Meta, StoryObj } from '@storybook/react-vite';
import { Card, CardContent } from './card';
import { SectionLabel } from './section-label';

// The small label over a group (the pattern of the stories is described in button.stories.tsx), in a white card as the
// days of „Следващите 7 дни“ on „Табло“ (A1-tablo.png). The text is given as it is written; the capitals are the style.
const meta = {
  title: 'components/SectionLabel',
  component: SectionLabel,
  args: { children: 'По-късно' },
  decorators: [
    (Story) => (
      <Card className="max-w-narrow">
        <CardContent>
          <Story />
        </CardContent>
      </Card>
    ),
  ],
} satisfies Meta<typeof SectionLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Plain: Story = {};

// The group of today, in the orange for text.
export const Accent: Story = {
  args: { variant: 'accent', children: 'днес · пн 30.11' },
};
