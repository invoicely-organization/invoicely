import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Segmented, type SegmentedOption, type SegmentedProps } from './segmented';

// The segmented control: two and three parts, the tabs, the wide one and one with a disabled part (the pattern is
// described in button.stories.tsx). The examples are the prototype's: „Разход“ / „Приход“ of С3, the absence of an
// employee („няма“, „болничен“, „отпуск“) and the tabs „Детайли“ of „Месецът“. Each story keeps its choice.
const KINDS = [
  { value: 'expense', label: 'Разход' },
  { value: 'income', label: 'Приход' },
] as const satisfies readonly SegmentedOption<string>[];

const ABSENCE = [
  { value: 'none', label: 'Няма' },
  { value: 'sick', label: 'Болничен' },
  { value: 'leave', label: 'Отпуск' },
] as const satisfies readonly SegmentedOption<string>[];

const DETAILS = [
  { value: 'sales', label: 'Дневник продажби' },
  { value: 'purchases', label: 'Дневник покупки' },
  { value: 'return', label: 'Справка-декларация' },
] as const satisfies readonly SegmentedOption<string>[];

// Keeps the choice, as a screen would; `onValueChange` of the args still sees every change.
function Choice(props: SegmentedProps<string>) {
  const [value, setValue] = useState(props.value);
  return (
    <Segmented
      {...props}
      value={value}
      onValueChange={(next) => {
        props.onValueChange(next);
        setValue(next);
      }}
    />
  );
}

const meta = {
  title: 'components/Segmented',
  component: Segmented,
  args: { label: 'Вид на документа', options: KINDS, value: 'expense', onValueChange: () => undefined },
  render: (args) => <Choice {...args} />,
} satisfies Meta<SegmentedProps<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoParts: Story = {};

export const ThreeParts: Story = {
  args: { label: 'Болничен или отпуск', options: ABSENCE, value: 'none' },
};

const panelId = (value: string) => `details-${value}`;

// The tabs control the panel under them: each tab names the id of its panel, the panels of the other tabs are hidden.
function DetailTabs(props: SegmentedProps<string>) {
  const [value, setValue] = useState(props.value);
  return (
    <div className="grid gap-3">
      <Segmented
        {...props}
        variant="tabs"
        panelId={panelId}
        value={value}
        onValueChange={(next) => {
          props.onValueChange(next);
          setValue(next);
        }}
      />
      {DETAILS.map((tab) => (
        <p key={tab.value} id={panelId(tab.value)} role="tabpanel" hidden={tab.value !== value}>
          {tab.label} за октомври 2026.
        </p>
      ))}
    </div>
  );
}

export const Tabs: Story = {
  args: { label: 'Детайли', options: DETAILS, value: 'sales' },
  render: (args) => <DetailTabs {...args} />,
};

// In a card or a dialog it takes the whole width, the parts equal (С3 „Разход“ / „Приход“).
export const Wide: Story = {
  args: { wide: true },
  render: (args) => (
    <div className="max-w-sm">
      <Choice {...args} />
    </div>
  ),
};

export const WithDisabledPart: Story = {
  args: {
    label: 'Болничен или отпуск',
    options: [ABSENCE[0], ABSENCE[1], { ...ABSENCE[2], disabled: true }],
    value: 'none',
  },
};
