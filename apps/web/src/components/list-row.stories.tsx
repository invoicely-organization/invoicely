import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from './badge';
import { Button } from './button';
import { Card, CardContent } from './card';
import { ListRow } from './list-row';

// The row of a list (the pattern of the stories is described in button.stories.tsx). A row stands in a white card, as
// on „Табло“ (A1-tablo.png, „Следващите 7 дни“). In the app a whole-row link is a router Link
// (`link={<Link to="…" />}`) and the names of firms are links to their screens; here plain <a>. The props of ListRow are
// a union (a link, a button or neither), so each story draws its row in `render`.
const meta = {
  title: 'components/ListRow',
  component: ListRow,
  decorators: [
    (Story) => (
      <Card className="max-w-content">
        <CardContent className="grid gap-2">
          <Story />
        </CardContent>
      </Card>
    ),
  ],
} satisfies Meta<typeof ListRow>;

export default meta;
type Story = StoryObj;

const title = 'ДДС за 11.2026';
const description = '12 фирми: Фирма А ЕООД, Фирма Б ООД, Фирма В ЕООД и др.';
const nap = <Badge variant="secondary">НАП</Badge>;
const napAndOpen = (
  <>
    {nap}
    <Button variant="inverse" size="sm">
      Отвори
    </Button>
  </>
);

// Only the title and the muted line.
export const TextOnly: Story = {
  render: () => <ListRow title={title} description={description} />,
};

// On the right a chip and the dark button „Отвори“.
export const WithChipAndButton: Story = {
  render: () => <ListRow title={title} description={description} end={napAndOpen} />,
};

// The whole row is one link: the chip and the arrow on the right.
export const WholeRowLink: Story = {
  render: () => <ListRow title={title} description={description} end={nap} link={<a href="#vat-2026-11" />} />,
};

// The whole row is one button (as „Банка · до 31.10“ on „Месецът“).
export const WholeRowButton: Story = {
  render: () => (
    <ListRow
      title="Банка · до 31.10"
      description="42 движения, сверени от AI"
      end={<Badge variant="success">всичко има документ</Badge>}
      onClick={() => undefined}
    />
  ),
};

// An inline link of the prototype (`.link`): dark text underlined in the colour of the lines.
const firmLink =
  'rounded-xs font-medium text-foreground underline decoration-border decoration-2 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring';

// The names of the firms are links and „Отвори“ is a button of its own, so the row itself is not a control.
export const WithLinksInside: Story = {
  render: () => (
    <ListRow
      title="ДДС за октомври"
      description={
        <>
          61 фирми:{' '}
          <a className={firmLink} href="#firm-a">
            Фирма А ЕООД
          </a>
          ,{' '}
          <a className={firmLink} href="#firm-b">
            Фирма Б ООД
          </a>{' '}
          и др. · 14.11 е събота
        </>
      }
      end={napAndOpen}
    />
  ),
};

const long = 'Много Дълго Име На Една Тестова Фирма За Проверка На Пренасянето ЕООД';

// Texts longer than the row break onto new lines; the right side stays in the row.
export const LongText: Story = {
  render: () => (
    <ListRow
      title={`Приложение 9 · ${long} · ${long}`}
      description={`${long}, ${long} и още 40 фирми със срок до 16.11`}
      end={napAndOpen}
    />
  ),
};
