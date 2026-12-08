import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from './button';
import { ListRow } from './list-row';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from './sheet';

// The panel that slides in from the right (the pattern of the stories is described in button.stories.tsx), as „Още“ of
// the menu of a company (INV-109): a button opens it; the rows are the rows of a list, each a link with its sentence
// (in the app router Links; here plain <a> to "#" anchors). e2e/list-organisms-browser.test.mjs opens it with the
// keyboard, at 1280 and 375 px.
const meta = {
  title: 'components/Sheet',
  component: Sheet,
} satisfies Meta<typeof Sheet>;

export default meta;
type Story = StoryObj<typeof meta>;

const ROWS = [
  ['Данни на фирмата', 'Име, ЕИК, ДДС и адрес', 'data'],
  ['Срокове', 'Законовите срокове и напомнянията', 'deadlines'],
  ['Номерация', 'Началните номера на фактурите и протоколите', 'numbering'],
  ['Банкови сметки', 'Сметките, които излизат във фактурите', 'bank-accounts'],
] as const;

export const Right: Story = {
  render: () => (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">Отвори панела</Button>
      </SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <SheetHeader>
          <SheetTitle>Още</SheetTitle>
        </SheetHeader>
        <ul className="grid gap-2">
          {ROWS.map(([label, hint, anchor]) => (
            <li key={anchor}>
              <ListRow title={label} description={hint} link={<a href={`#${anchor}`} />} />
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  ),
};
