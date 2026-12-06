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
  // INV-84: ReasonDialog, an action that asks why (ADR-010 "Отхвърлянето иска причина"; ADR-001 §12 "Отключи").
  reason: 'Причина',
  reasonRequired: 'Въведи причина',
  reasonMax: (max: number): string => `До ${String(max)} знака`,
  actionFailed: 'Не е записано. Опитай пак.',
  noResults: 'Няма резултати',
  addNew: 'Добави нов',
  searchFailed: 'Търсенето не успя. Опитай пак.',
  suggestions: 'Предложения',
} as const;

// INV-109: the texts of DataTable (К5: the failed request; К7: the row of the sums of the server).
export const dataTableTexts = {
  loadError: 'Не успяхме да заредим данните',
  total: 'Общо',
  // A search with no match (the proposal of INV-109; the empty state of `empty` is for a list with no rows at all).
  noMatch: 'Няма резултати по търсенето',
} as const;

// INV-109: the menu of a company. The labels and sentences of the points are the tables of the task; the name of the
// menu, „Още“, „Меню“ and the titles of the panels are its proposal (Agent notes: Discovery 1 gives no names here).
export const companyNavTexts = {
  label: 'Меню на фирмата',
  more: 'Още',
  menu: 'Меню',
  dashboard: 'Табло',
  tasks: 'Задачи',
  documents: 'Документи',
  sales: 'Продажби',
  data: 'Данни на фирмата',
  dataHint: 'Име, ЕИК, ДДС и адрес',
  deadlines: 'Срокове',
  deadlinesHint: 'Законовите срокове и напомнянията',
  counterparties: 'Контрагенти',
  counterpartiesHint: 'Клиенти и доставчици',
  products: 'Продукти и услуги',
  productsHint: 'Какво продава фирмата и на каква цена',
  numbering: 'Номерация',
  numberingHint: 'Началните номера на фактурите и протоколите',
  bankAccounts: 'Банкови сметки',
  bankAccountsHint: 'Сметките, които излизат във фактурите',
  periods: 'Периоди',
  periodsHint: 'Месеците на фирмата и кои са заключени',
  chart: 'Сметкоплан',
  chartHint: 'Сметките на фирмата',
} as const;

// ADR-001 §3 (INV-90 К6): the question before a page with changes not saved is left.
export const unsavedChangesTexts = {
  question: 'Имаш незаписани промени. Да ги откажа ли?',
  stay: 'Остани',
  discard: 'Откажи промените',
} as const;

// The window of a conflict of versions (ADR-001 §11).
export const conflictTexts = {
  keepMine: 'Запиши моите промени върху новата версия',
  dropMine: 'Отхвърли моите промени',
} as const;

// INV-105: the texts of FileViewer.
export const fileViewerTexts = {
  toolbar: 'Файл',
  fitWidth: 'По ширина',
  actualSize: '100%',
  zoomIn: 'По-голямо',
  zoomOut: 'По-малко',
  rotate: 'Завърти',
  previousPage: 'Предишна',
  nextPage: 'Следваща',
  page: (n: number, of: number): string => `Страница ${String(n)} от ${String(of)}`,
  download: 'Свали оригинала',
  noFile: 'Няма файл',
  loadFailed: 'Файлът не се зареди',
} as const;

// INV-105: the texts of FileDropzone.
export const fileDropzoneTexts = {
  prompt: 'Пусни файлове тук или избери от компютъра',
  choose: 'Избери файлове',
  camera: 'Снимай документ',
  unsupportedFormat: 'Форматът не се поддържа. Качи PDF, JPG или PNG.',
  emptyFile: 'Файлът е празен.',
  tooLarge: (megabytes: number): string => `Файлът е над ${String(megabytes)} MB.`,
  tooMany: (max: number): string => `Най-много ${String(max)} файла наведнъж`,
} as const;

// The short and the full name of a day of the week, 0 for Monday (weekdayMondayFirst of shared/date): „пн“, „събота“
// (INV-88: the days of „Следващите 7 дни“ and „14.11 е събота“).
export function weekdayShort(weekday: number): string {
  return formTexts.weekdaysShort[weekday] ?? '';
}

export function weekdayName(weekday: number): string {
  return formTexts.weekdays[weekday] ?? '';
}

/** "октомври 2026" for the header of the calendar; with `capital`, "Октомври 2026" for the label of a group of rows
 * (INV-86 К22). */
export function monthTitle(year: number, month: number, capital = false): string {
  const name = formTexts.months[month - 1] ?? '';
  return `${capital ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : name} ${String(year)}`;
}

/** "31 октомври 2026, събота": what a screen reader hears on a day of the calendar. */
export function dayLabel(year: number, month: number, day: number, weekday: number): string {
  return `${String(day)} ${formTexts.months[month - 1] ?? ''} ${String(year)}, ${formTexts.weekdays[weekday] ?? ''}`;
}
