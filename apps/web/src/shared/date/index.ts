// shared/date: the accounting date as the text "YYYY-MM-DD" and the period as "YYYY-MM" (ADR-001 §6). The only place
// of apps/web where `Date` may be used (todaySofia).
export {
  addDays,
  addMonths,
  dateParts,
  daysInMonth,
  formatDate,
  formatDateSofia,
  formatDayMonth,
  formatPeriod,
  formatTimeSofia,
  isLeapYear,
  parseDateInput,
  toIsoDate,
  todaySofia,
  weekdayMondayFirst,
} from './date';
export type { DateParts } from './date';
