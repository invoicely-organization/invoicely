// Texts of the shared components (ADR-001 "14. Текстове и език").
export const sharedComponentsTexts = {
  loading: 'Зарежда се',
  retry: 'Опитай пак',
  requestId: (id: string): string => `Номер на заявката: ${id}`,
} as const;

// INV-111: the texts of the common parts of the forms.
export const formTexts = {
  moneyInvalid: 'Въведи сума с до 2 знака след запетаята',
  moneyNegative: 'Сумата не може да е отрицателна',
  moneyTooLarge: 'Сумата е твърде голяма',
  decimalInvalid: 'Въведи число с до 4 знака след запетаята',
  decimalTooManyDecimals: 'До 4 знака след запетаята',
  decimalNegative: 'Числото не може да е отрицателно',
  decimalTooLarge: 'Числото е твърде голямо',
  dateInvalid: 'Невалидна дата',
  datePlaceholder: 'дд.мм.гггг',
  openCalendar: 'Избери дата от календара',
  calendar: 'Календар',
  previousMonth: 'Предишен месец',
  nextMonth: 'Следващ месец',
  months: [
    'януари',
    'февруари',
    'март',
    'април',
    'май',
    'юни',
    'юли',
    'август',
    'септември',
    'октомври',
    'ноември',
    'декември',
  ],
  weekdaysShort: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'],
  weekdays: ['понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота', 'неделя'],
  errorCount: (n: number): string => (n === 1 ? 'Има 1 грешка във формата' : `Има ${n} грешки във формата`),
  confirmCancel: 'Откажи',
  noResults: 'Няма резултати',
  addNew: 'Добави нов',
  searchFailed: 'Търсенето не успя. Опитай пак.',
  suggestions: 'Предложения',
} as const;

/** "октомври 2026" for the header of the calendar. */
export function monthTitle(year: number, month: number): string {
  return `${formTexts.months[month - 1] ?? ''} ${String(year)}`;
}

/** "31 октомври 2026, събота": what a screen reader hears on a day of the calendar. */
export function dayLabel(year: number, month: number, day: number, weekday: number): string {
  return `${String(day)} ${formTexts.months[month - 1] ?? ''} ${String(year)}, ${formTexts.weekdays[weekday] ?? ''}`;
}
