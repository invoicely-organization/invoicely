import type { DeadlineShiftReason, UpcomingRuleCode } from '@invoicely/shared';

// Texts of „Табло“ at "/" (ADR-001 "14. Текстове и език"; ADR-001 §8: "Текстът се прави в screens/dashboard/texts.ts");
// INV-88 К1–К26, exactly as in the task. The server gives kinds and numbers; here they become words.

// Bulgarian counts: „1 срок“, „3 срока“.
function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

export const dashboardTexts = {
  // К18
  title: 'Табло',
  subtitle: 'Всички фирми',
  addCompany: 'Добави фирма',
  search: 'Търси фирма или ЕИК',
  clearSearch: 'Изчисти търсенето',
  loadError: 'Таблото не се зареди',
  // К1, К24: the three tiles, their label and the line under the number.
  tilesLabel: 'Състояние на фирмите',
  tiles: {
    red: { label: 'Спешно', line: () => 'срок до 3 дни или блокираща находка' },
    yellow: { label: 'Има работа', line: () => 'находки или срок до 7 дни' },
    green: { label: 'Наред', line: (total: number) => `от ${String(total)} фирми` },
  },
  // К7, К8, К12
  today: 'Днес',
  seeAll: (n: number) => `Виж всички (${String(n)})`,
  noToday: 'Днес няма спешна работа',
  open: 'Отвори',
  // К9, К17, К19, К20, К22, К25
  week: 'Следващите 7 дни',
  weekCount: (n: number) => plural(n, 'срок', 'срока'),
  noWeek: 'Няма срокове тази седмица.',
  later: 'По-късно',
  todayLabel: 'днес',
  tomorrowLabel: 'утре',
  // Monday first, as weekdayMondayFirst of shared/date.
  weekdays: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'],
  dayLabel: (relative: string | null, weekday: string, dayMonth: string) =>
    relative === null ? `${weekday} ${dayMonth}` : `${relative} · ${weekday} ${dayMonth}`,
  laterTitle: (dayMonth: string, title: string) => `${dayMonth} · ${title}`,
  firmsCount: (n: number) => `${String(n)} фирми: `,
  andMore: ' и др.',
  separator: ', ',
  moved: (dayMonth: string, reason: DeadlineShiftReason) =>
    `${dayMonth} е ${{ saturday: 'събота', sunday: 'неделя', holiday: 'почивен ден' }[reason]}`,
  dot: ' · ',
  reminder: 'напомняне',
  // К25: the institution of a deadline, from its kind. ГФО has none here: it is published in the Търговски регистър,
  // which the task does not name (a question to Константин).
  institutions: {
    vat_return: 'НАП',
    nra_forms_1_6: 'НАП',
    cit_annual_return: 'НАП',
    cit_quarterly_advance: 'НАП',
    nssi_appendix_9: 'НОИ',
    annual_financial_statements: null,
  } satisfies Record<UpcomingRuleCode, string | null>,
  // К26: the list; К12: its empty states.
  listLabel: 'Всички фирми',
  empty: 'Още нямаш фирми',
  noMatch: 'Няма фирми по търсенето',
  firm: 'Фирма',
  left: 'Какво остава',
  eik: (eik: string) => `ЕИК ${eik}`,
  // К2–К6: the work behind the next action (ADR-001 §8: "Текстът събира срока и работата зад него").
  blocking: (n: number) => plural(n, 'блокираща находка', 'блокиращи находки'),
  critical: (n: number) => plural(n, 'критична находка', 'критични находки'),
  warnings: (n: number) => plural(n, 'предупреждение', 'предупреждения'),
  documents: (n: number) => plural(n, 'документ за преглед', 'документа за преглед'),
  join: (parts: readonly string[]) => parts.join(', '),
} as const;
