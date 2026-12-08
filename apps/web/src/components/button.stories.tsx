import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus, X } from 'lucide-react';
import { Button } from './button';

// INV-212: the pattern for the stories of components. One file next to the component, the title "components/<Name>", and
// one story for each thing a screen can choose (the variants, the sizes, the states), with every choice side by side.
// A story is laid out with the classes of the theme, like a screen: no inline style, no value of its own.
const meta = {
  title: 'components/Button',
  component: Button,
  args: { children: 'Запази' },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

const row = 'flex flex-wrap items-center gap-2';

// `default` is the one main action of a screen (the orange pill, as „Вход“ on the login screen).
export const Variants: Story = {
  render: (args) => (
    <div className={row}>
      <Button {...args} variant="default">
        Вход
      </Button>
      <Button {...args} variant="outline">
        Запази
      </Button>
      <Button {...args} variant="secondary">
        Отказ
      </Button>
      <Button {...args} variant="inverse">
        Добави фирма
      </Button>
      <Button {...args} variant="ghost">
        Пропусни
      </Button>
      <Button {...args} variant="destructive">
        Изтрий
      </Button>
      <Button {...args} variant="link">
        Защо е наред?
      </Button>
    </div>
  ),
};

// A button with only an icon (`size="icon"`) has no text, so it always carries its name in `aria-label`.
export const Sizes: Story = {
  render: (args) => (
    <div className={row}>
      <Button {...args} size="sm">
        Отвори
      </Button>
      <Button {...args} size="default">
        Запази
      </Button>
      <Button {...args} size="lg">
        Качи документ
      </Button>
      <Button {...args} size="icon" variant="outline" aria-label="Затвори">
        <X />
      </Button>
      {/* `inline`: a link inside a line of text (INV-88, the names of the firms in „Следващите 7 дни“). */}
      <p className="text-sm text-muted-foreground">
        12 фирми:{' '}
        <Button {...args} variant="link" size="inline">
          Фирма А ЕООД
        </Button>{' '}
        и др.
      </p>
    </div>
  ),
};

export const WithIcon: Story = {
  render: (args) => (
    <div className={row}>
      <Button {...args}>
        <Plus />
        Добави фирма
      </Button>
      <Button {...args} variant="outline" size="sm">
        <Plus />
        Нов документ
      </Button>
    </div>
  ),
};

export const Disabled: Story = {
  args: { disabled: true },
  render: (args) => (
    <div className={row}>
      <Button {...args} variant="default" />
      <Button {...args} variant="outline" />
      <Button {...args} variant="inverse" />
    </div>
  ),
};
