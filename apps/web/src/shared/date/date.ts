// The accounting date is the text "YYYY-MM-DD" and the period the text "YYYY-MM" (ADR-001 §6). Everything here works on
// the text and on whole numbers, so the time zone of the browser never moves a date: 31.10.2026 stays 31.10.2026 in
// Europe/Sofia and in America/Los_Angeles.

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export interface DateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The parts of "YYYY-MM-DD", or null when the text is not an existing date. */
export function dateParts(iso: string): DateParts | null {
  const m = ISO_DATE.exec(iso);
  if (m === null) return null;
  const year = Number.parseInt(m[1] ?? '', 10);
  const month = Number.parseInt(m[2] ?? '', 10);
  const day = Number.parseInt(m[3] ?? '', 10);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function toIsoDate(parts: DateParts): string {
  return `${String(parts.year).padStart(4, '0')}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

// "31.10.2026", "31.10.26", "3.1.2026"; a two-digit year is 20yy. The separator may also be "/" or "-".
const TYPED_DATE = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/;

/**
 * The text of a date field as "YYYY-MM-DD": `null` for an empty text, `'invalid'` for a text that is not an existing
 * date (31.11.2026, 32.01.2026). Accepts "дд.мм.гггг", "д.м.гггг", "дд.мм.гг" and "гггг-мм-дд".
 */
export function parseDateInput(text: string): string | null | 'invalid' {
  const t = text.trim();
  if (t === '') return null;
  if (ISO_DATE.test(t)) return dateParts(t) === null ? 'invalid' : t;
  const m = TYPED_DATE.exec(t);
  if (m === null) return 'invalid';
  const yearText = m[3] ?? '';
  const parts: DateParts = {
    day: Number.parseInt(m[1] ?? '', 10),
    month: Number.parseInt(m[2] ?? '', 10),
    year: Number.parseInt(yearText.length === 2 ? `20${yearText}` : yearText, 10),
  };
  const iso = toIsoDate(parts);
  return dateParts(iso) === null ? 'invalid' : iso;
}

/** "2026-10-31" as "31.10.2026" (ADR-001 §7: without "г."). A text that is not a date is returned as it is. */
export function formatDate(iso: string): string {
  const p = dateParts(iso);
  return p === null ? iso : `${pad2(p.day)}.${pad2(p.month)}.${String(p.year).padStart(4, '0')}`;
}

/** "2026-11-30" as "30.11": the day and the month, without the year (INV-88: the days of „Следващите 7 дни“, "14.11 е
 * събота"). A text that is not a date is returned as it is. */
export function formatDayMonth(iso: string): string {
  const p = dateParts(iso);
  return p === null ? iso : `${pad2(p.day)}.${pad2(p.month)}`;
}

/** "2026-10" as "10.2026", the period in a table (ADR-001 §7). A text that is not a period is returned as it is. */
export function formatPeriod(period: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  return m === null ? period : `${m[2] ?? ''}.${m[1] ?? ''}`;
}

/** "2026-10" plus `n` months: addMonths("2026-10", 1) is "2026-11", addMonths("2026-01", -1) is "2025-12". */
export function addMonths(period: string, n: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (m === null) throw new Error(`not a period: ${period}`);
  const index = Number.parseInt(m[1] ?? '', 10) * 12 + Number.parseInt(m[2] ?? '', 10) - 1 + n;
  const year = Math.floor(index / 12);
  return `${String(year).padStart(4, '0')}-${pad2(index - year * 12 + 1)}`;
}

/** "2026-10-31" plus `n` days, across months and years. */
export function addDays(iso: string, n: number): string {
  const p = dateParts(iso);
  if (p === null) throw new Error(`not a date: ${iso}`);
  let { year, month } = p;
  let day = p.day + n;
  while (day > daysInMonth(year, month)) {
    day -= daysInMonth(year, month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  while (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day += daysInMonth(year, month);
  }
  return toIsoDate({ year, month, day });
}

/** The day of the week of a date, 0 for Monday to 6 for Sunday (Zeller's congruence, on whole numbers). */
export function weekdayMondayFirst(parts: DateParts): number {
  const m = parts.month < 3 ? parts.month + 12 : parts.month;
  const y = parts.month < 3 ? parts.year - 1 : parts.year;
  const k = y % 100;
  const j = Math.floor(y / 100);
  const h = (parts.day + Math.floor((13 * (m + 1)) / 5) + k + Math.floor(k / 4) + Math.floor(j / 4) + 5 * j) % 7;
  // h: 0 Saturday, 1 Sunday, 2 Monday, ...
  return (h + 5) % 7;
}

/** The hour of a moment in Bulgaria: "14:05" for "2026-11-30T12:05:00Z" (ADR-001 §7). A text that is not a moment is
 * returned as it is. */
export function formatTimeSofia(moment: string): string {
  const at = new Date(moment);
  if (Number.isNaN(at.getTime())) return moment;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Sofia',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

// The day of a moment in Bulgaria as "YYYY-MM-DD", whatever the time zone of the browser.
function sofiaIsoDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** The day of a moment in Bulgaria: "01.12.2026" for "2026-11-30T22:30:00Z" (ADR-001 §7). A text that is not a moment
 * is returned as it is. */
export function formatDateSofia(moment: string): string {
  const at = new Date(moment);
  if (Number.isNaN(at.getTime())) return moment;
  return formatDate(sofiaIsoDate(at));
}

/** Today in Bulgaria as "YYYY-MM-DD", whatever the time zone of the browser. */
export function todaySofia(): string {
  return sofiaIsoDate(new Date());
}
