import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus, Upload } from 'lucide-react';
import { Button } from './button';
import { PageHeader } from './page-header';

// The start of every screen (the pattern of the stories is described in button.stories.tsx). In the app the link back
// is a router Link (`back={<Link to="/">Табло</Link>}`); here a plain <a>.
const meta = {
  title: 'components/PageHeader',
  component: PageHeader,
  args: { title: 'Табло' },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TitleOnly: Story = {};

// „Табло“ of the prototype (A1-tablo.png): the title, the muted line and one button on the right.
export const WithAction: Story = {
  args: {
    description: 'Всички фирми',
    actions: (
      <Button variant="outline">
        <Plus />
        Добави клиент
      </Button>
    ),
  },
};

// A screen inside a firm (A2-mesecat--prazna-firma.png): the link back, the title, the line and the actions.
const full = {
  back: <a href="#dashboard">Табло</a>,
  title: 'Ведра Дизайн ЕООД',
  description: 'ЕИК 204715630 · октомври 2026',
  actions: (
    <Button>
      <Upload />
      Качи документи
    </Button>
  ),
};

export const Full: Story = {
  args: full,
};

// A phone: the actions go under the title.
export const Narrow: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  args: full,
};
