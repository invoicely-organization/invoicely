import type { Meta, StoryObj } from '@storybook/react-vite';
import { Card, CardContent } from './card';
import { KeyValue, KeyValueList } from './key-value-list';

// The column of „label: value“ pairs (the pattern of the stories is described in button.stories.tsx), in a white card
// as the data of a firm found by its ЕИК (A0-dobavi-klient--eik-namerena.png) and of a document (D2-dokument.png).
const meta = {
  title: 'components/KeyValueList',
  component: KeyValueList,
  decorators: [
    (Story) => (
      <Card className="max-w-narrow">
        <CardContent>
          <Story />
        </CardContent>
      </Card>
    ),
  ],
} satisfies Meta<typeof KeyValueList>;

export default meta;
type Story = StoryObj<typeof meta>;

function Firm(props: { readonly manager?: string }) {
  return (
    <KeyValueList>
      <KeyValue label="Фирма">Фирма Г ЕООД</KeyValue>
      <KeyValue label="ЕИК">
        <span className="font-mono">204715630</span>
      </KeyValue>
      <KeyValue label="Адрес">ул. Тестова 1, 1000 София</KeyValue>
      <KeyValue label="Управител">{props.manager}</KeyValue>
      <KeyValue label="ДДС">регистрирана по ЗДДС</KeyValue>
    </KeyValueList>
  );
}

export const ThreePairs: Story = {
  render: () => (
    <KeyValueList>
      <KeyValue label="Фирма">Фирма Г ЕООД</KeyValue>
      <KeyValue label="Адрес">ул. Тестова 1, 1000 София</KeyValue>
      <KeyValue label="ДДС">регистрирана по ЗДДС</KeyValue>
    </KeyValueList>
  ),
};

// The register does not give the manager: in place of the value, „—“.
export const MissingValue: Story = {
  render: () => <Firm />,
};

// A phone: each value goes under its label.
export const Narrow: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  render: () => <Firm manager="Иван Тестов" />,
};
