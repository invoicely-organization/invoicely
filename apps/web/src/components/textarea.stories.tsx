import type { Meta, StoryObj } from '@storybook/react-vite';
import { FormField } from './form-field';
import { Textarea } from './textarea';

// INV-219: the text of several lines of a form („Бележка“ of an invoice), with its label, hint and error from FormField.
const meta = {
  title: 'components/Textarea',
  component: Textarea,
} satisfies Meta<typeof Textarea>;

export default meta;
type Story = StoryObj<typeof meta>;

const column = 'flex max-w-md flex-col gap-5';

export const States: Story = {
  render: () => (
    <div className={column}>
      <FormField name="note" label="Бележка" hint="до 500 знака">
        <Textarea placeholder="Текст, който излиза на фактурата" />
      </FormField>
      <FormField name="note-filled" label="Бележка">
        <Textarea defaultValue="Плащане до 14 дни по банков път." />
      </FormField>
      <FormField name="note-wrong" label="Бележка" error="Бележката е до 500 знака">
        <Textarea defaultValue="Твърде дълъг текст" />
      </FormField>
      <FormField name="note-off" label="Бележка">
        <Textarea defaultValue="Само за четене" disabled />
      </FormField>
    </div>
  ),
};
