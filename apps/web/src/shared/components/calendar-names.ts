import { t, type TextKey } from '../../i18n/t';

// The names of the days and the months, Monday first (ADR-001 §14: the texts are keys of bg.json).
const MONTHS = [
  'form.months.0', 'form.months.1', 'form.months.2', 'form.months.3', 'form.months.4', 'form.months.5',
  'form.months.6', 'form.months.7', 'form.months.8', 'form.months.9', 'form.months.10', 'form.months.11',
] as const satisfies readonly TextKey[];
const WEEKDAYS = [
  'form.weekdays.0', 'form.weekdays.1', 'form.weekdays.2', 'form.weekdays.3', 'form.weekdays.4', 'form.weekdays.5',
  'form.weekdays.6',
] as const satisfies readonly TextKey[];
const WEEKDAYS_SHORT = [
  'form.weekdaysShort.0', 'form.weekdaysShort.1', 'form.weekdaysShort.2', 'form.weekdaysShort.3',
  'form.weekdaysShort.4', 'form.weekdaysShort.5', 'form.weekdaysShort.6',
] as const satisfies readonly TextKey[];

const textAt = (keys: readonly TextKey[], index: number): string => {
  const key = keys[index];
  return key === undefined ? '' : t(key);
};

/** The seven days of a week as headers of the calendar: the short name and the whole one. */
export const WEEK: readonly { readonly short: string; readonly name: string }[] = WEEKDAYS.map((key, i) => ({
  short: textAt(WEEKDAYS_SHORT, i),
  name: t(key),
}));

export function weekdayShort(weekday: number): string {
  return textAt(WEEKDAYS_SHORT, weekday);
}

export function weekdayName(weekday: number): string {
  return textAt(WEEKDAYS, weekday);
}

/** "октомври 2026" for the header of the calendar; with `capital`, "Октомври 2026" for the label of a group of rows
 * (INV-86 К22). */
export function monthTitle(year: number, month: number, capital = false): string {
  const name = textAt(MONTHS, month - 1);
  return `${capital ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : name} ${String(year)}`;
}

/** "31 октомври 2026, събота": what a screen reader hears on a day of the calendar. */
export function dayLabel(year: number, month: number, day: number, weekday: number): string {
  return `${String(day)} ${textAt(MONTHS, month - 1)} ${String(year)}, ${textAt(WEEKDAYS, weekday)}`;
}
