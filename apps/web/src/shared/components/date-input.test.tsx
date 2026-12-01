// @vitest-environment jsdom
// INV-111 К5, К6, К7: DateInput shows "дд.мм.гггг", has a calendar and gives the accounting date as text "YYYY-MM-DD",
// without `Date` (ADR-001 §6). "Готово е": the tests of DateInput run in both time zones, Europe/Sofia and
// America/Los_Angeles, and pass through 25.10.2026 (the change to winter time) and 31.10.2026.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/shared/components/index.ts exports `DateInput`.
// - DateInput is a controlled field that takes the spread `field` of react-hook-form's <Controller>: `value: string |
//   null` ("2026-10-31"), `onChange(value: string | null)`, `onBlur()`, `name`, `ref` (to the input element), `disabled`.
// - It renders one text field (role "textbox") and one button that opens the calendar. The calendar opens on the month
//   of the current value; each day of that month is a button (or a gridcell) whose text is the day number. A click on
//   a day sets the value.
// - When the text is not a date it shows its own message under the field and passes no date on to the form.
// - The time zone is switched with process.env.TZ (Node applies it at once); each test checks that it took effect.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Controller, useForm } from 'react-hook-form';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { Button } from '../ui/button';
import { DateInput } from './index';

afterEach(cleanup);

interface DocumentDateForm {
  issueDate: string | null;
}

function DateHarness(props: { readonly onValid: (values: DocumentDateForm) => void; readonly initial: string | null }) {
  const form = useForm<DocumentDateForm>({ defaultValues: { issueDate: props.initial } });
  return (
    <form noValidate onSubmit={form.handleSubmit(props.onValid)}>
      <div data-testid="date-input">
        <Controller control={form.control} name="issueDate" render={({ field }) => <DateInput {...field} />} />
      </div>
      <Button type="submit">Запиши</Button>
    </form>
  );
}

function setup(initial: string | null = null) {
  const onValid = vi.fn<(values: DocumentDateForm) => void>();
  render(<DateHarness onValid={onValid} initial={initial} />);
  const box = screen.getByTestId('date-input');
  const input = within(box).getByRole('textbox');
  const submit = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Запиши' }));
    });
    return onValid.mock.calls.at(-1)?.[0];
  };
  return { box, input, submit };
}

async function typeAndSubmit(text: string) {
  const { input, submit } = setup();
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
  return { input, submitted: await submit() };
}

// The day button of the open calendar with the given number.
function day(n: number): HTMLElement {
  const text = String(n);
  const pick = (els: HTMLElement[]) => els.filter((el) => el.textContent?.trim() === text && !el.hasAttribute('disabled'));
  const buttons = pick(screen.queryAllByRole('button'));
  const found = buttons.length > 0 ? buttons : pick(screen.queryAllByRole('gridcell'));
  if (found.length !== 1) throw new Error(`the calendar shows ${found.length} days "${text}", expected one`);
  const [only] = found;
  if (only === undefined) throw new Error(`no day "${text}" in the calendar`);
  return only;
}

async function pickFromCalendar(dayOfOctober: number) {
  // Opens on October 2026: the value before the pick is 01.10.2026.
  const { box, submit } = setup('2026-10-01');
  const opener = within(box).getByRole('button');
  await act(async () => {
    fireEvent.click(opener);
  });
  await act(async () => {
    fireEvent.click(day(dayOfOctober));
  });
  return submit();
}

// The offset of local midnight on 31.10.2026, in minutes (Date.getTimezoneOffset): Sofia is UTC+2 after 25.10.2026,
// Los Angeles is UTC-7 until 01.11.2026. Read from the IANA zone rules; this only checks that the test runs in the zone.
const ZONES = [
  { tz: 'Europe/Sofia', offsetOn31Oct: -120 },
  { tz: 'America/Los_Angeles', offsetOn31Oct: 420 },
] as const;

describe.each(ZONES)('DateInput in $tz', ({ tz, offsetOn31Oct }) => {
  const before = process.env['TZ'];
  beforeAll(() => {
    process.env['TZ'] = tz;
  });
  afterAll(() => {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  });
  const inZone = () => expect(new Date(2026, 9, 31).getTimezoneOffset()).toBe(offsetOn31Oct);

  test.each([
    ['31.10.2026', '2026-10-31'], // К5
    ['31.10.26', '2026-10-31'], // К5
    ['3.1.2026', '2026-01-03'], // К5
  ])(`К5 (${tz}): "%s" gives "%s"`, async (text, expected) => {
    inZone();
    const { submitted } = await typeAndSubmit(text);
    expect(submitted?.issueDate).toBe(expected); // К5: стойността е съответно "2026-10-31", "2026-10-31" и "2026-01-03"
  });

  test.each(['31.11.2026', '32.01.2026'])(`К6 (${tz}): "%s" shows "Невалидна дата" and passes no value`, async (text) => {
    inZone();
    const { input, submitted } = await typeAndSubmit(text);
    const message = screen.getByText('Невалидна дата'); // К6
    expect(input.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // К6: под полето
    expect(typeof submitted?.issueDate).not.toBe('string'); // К6: стойността не се подава
  });

  test(`К7 (${tz}): 31.10.2026 picked from the calendar gives "2026-10-31"`, async () => {
    inZone();
    const submitted = await pickFromCalendar(31);
    expect(submitted?.issueDate).toBe('2026-10-31'); // К7
  });

  test(`К7 (${tz}): 25.10.2026, the change to winter time, picked from the calendar gives "2026-10-25"`, async () => {
    inZone();
    const submitted = await pickFromCalendar(25);
    expect(submitted?.issueDate).toBe('2026-10-25'); // К7: същото за 25.10.2026
  });
});

// INV-83 К9: a wrong text and an empty one both give the form null; `onTextValidity` tells them apart, so the form can
// keep "Запиши" inactive on "31.11.2026" while an empty field still gets "Задължително поле" on "Запиши".
test('INV-83 К9: onTextValidity is false for a text that is not a date, true for a date and for an empty field', () => {
  const seen: boolean[] = [];
  render(<DateInput value={null} onChange={() => undefined} onTextValidity={(valid) => seen.push(valid)} />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '31.11.2026' } });
  fireEvent.change(input, { target: { value: '01.12.2026' } });
  fireEvent.change(input, { target: { value: '' } });
  expect(seen).toEqual([false, true, true]);
});
