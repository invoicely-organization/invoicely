// The legal deadlines and the reminders of one company (INV-86; ADR-010 "Задачи"; Етапите на v1, M1). Pure: the facts
// of the company, the versions of the rules (deadline_rules) and the non-working days (holidays) come in as arguments.
// Which rule is a task and which only a reminder is the table "Кои срокове важат за фирмата" of INV-86:
// - ДДС (vat_return): for the months with a VAT registration (vat_registered_from to vat_deregistered_at);
// - обр. 1 и обр. 6 (nra_forms_1_6): while "Има служители" is on;
// - reminders only, never a task and never red: ГДД (cit_annual_return), ГФО (annual_financial_statements), the advance
//   payments by ЗКПО (cit_quarterly_advance), and Приложение 9 (nssi_appendix_9) with employees, whose date depends on
//   the sick leave (M9), so it has none here.
// The ЗДДФЛ tax (pit_tax) is declared with обр. 6 on the same date and is not a deadline of its own here.
import { type DeadlineRuleInput, dueDate, type LocalDate, parseLocalDate, parseYearMonth, type YearMonth } from './calendar.ts';

// What decides the deadlines of a company: from when the platform keeps it, its VAT registration and "Има служители".
export interface CompanyDeadlineFacts {
  readonly startDate: LocalDate;
  readonly vatRegisteredFrom: LocalDate | null;
  readonly vatDeregisteredAt: LocalDate | null;
  readonly hasEmployees: boolean;
}

// One version of a rule (a row of deadline_rules): in force from `validFrom` to `validTo` (inclusive; empty: no end).
export interface DeadlineRuleVersion extends DeadlineRuleInput {
  readonly id: string;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
}

export const LEGAL_DEADLINE_CODES = ['vat_return', 'nra_forms_1_6'] as const;
export type LegalDeadlineCode = (typeof LEGAL_DEADLINE_CODES)[number];

export const REMINDER_CODES = ['cit_quarterly_advance', 'cit_annual_return', 'annual_financial_statements', 'nssi_appendix_9'] as const;
export type ReminderCode = (typeof REMINDER_CODES)[number];

// A legal deadline of the company: the rule (its code and the id of the version used, ADR-006 §3), the month of the
// obligation and the due date.
export interface CompanyDeadline {
  readonly ruleCode: LegalDeadlineCode;
  readonly ruleId: string;
  readonly period: YearMonth;
  readonly dueDate: LocalDate;
}

// A reminder: the next one of its rule from today; Приложение 9 has neither a period nor a date.
export interface CompanyReminder {
  readonly ruleCode: ReminderCode;
  readonly ruleId: string;
  readonly period: YearMonth | null;
  readonly dueDate: LocalDate | null;
}

export interface DeadlinesInput {
  readonly company: CompanyDeadlineFacts;
  readonly rules: readonly DeadlineRuleVersion[];
  readonly holidays: Iterable<LocalDate>;
  // Today in Bulgaria (sofiaDate of the clock).
  readonly today: LocalDate;
}

// The number of the day since 01.03.0000 of the proleptic Gregorian calendar (integer arithmetic only, no Date, so the
// time zone of the process changes nothing).
function dayNumber(date: LocalDate): number {
  const { year, month, day } = parseLocalDate(date);
  const y = month <= 2 ? year - 1 : year;
  const m = month <= 2 ? month + 9 : month - 3;
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + Math.floor((153 * m + 2) / 5) + day - 1;
}

// The days from `today` to `due`: 0 today, 1 tomorrow, -14 fourteen days ago (ADR-001 §6: the server counts them).
export function daysUntil(today: LocalDate, due: LocalDate): number {
  return dayNumber(due) - dayNumber(today);
}

// ADR-010 "Приоритет по законовия срок": red when the deadline is passed (`overdue`) or today or in up to 3 days
// (`due_soon`).
export function deadlineUrgency(daysLeft: number): 'overdue' | 'due_soon' | null {
  if (daysLeft < 0) return 'overdue';
  if (daysLeft <= 3) return 'due_soon';
  return null;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function monthIndex(period: YearMonth): number {
  const { year, month } = parseYearMonth(period);
  return year * 12 + month - 1;
}

function monthOf(index: number): YearMonth {
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1, 2)}`;
}

function lastDay(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

// INV-86 "до 3 месеца напред от днес": the same day 3 months later, the last day of that month when it has no such day
// (30.11.2026 gives 28.02.2027, К4).
export function deadlineWindowEnd(today: LocalDate): LocalDate {
  const { year, month, day } = parseLocalDate(today);
  const index = year * 12 + month - 1 + 3;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(Math.min(day, lastDay(y, m)), 2)}`;
}

// The version of a rule in force on the first day of the period (ADR-006 §3: a record keeps the version it used; the
// period of the obligation picks it, as the month of the payroll picks its parameters). None: no deadline.
function versionFor(rules: readonly DeadlineRuleVersion[], code: string, period: YearMonth): DeadlineRuleVersion | null {
  const on = `${period}-01`;
  return rules.find((r) => r.code === code && r.validFrom <= on && (r.validTo === null || r.validTo >= on)) ?? null;
}

// A month with a VAT registration: registered by its last day and not deregistered before its first day (К5: the
// registration ended on 15.10.2026, so 10.2026 is the last VAT month).
function vatMonth(company: CompanyDeadlineFacts, period: YearMonth): boolean {
  const { vatRegisteredFrom: from, vatDeregisteredAt: to } = company;
  if (from === null) return false;
  const { year, month } = parseYearMonth(period);
  const first = `${period}-01`;
  const last = `${period}-${pad(lastDay(year, month), 2)}`;
  return from <= last && (to === null || to >= first);
}

function applies(code: LegalDeadlineCode, company: CompanyDeadlineFacts, period: YearMonth): boolean {
  return code === 'vat_return' ? vatMonth(company, period) : company.hasEmployees;
}

// The legal deadlines of the company: every month from the month of its start date (the older ones are of the old
// software) whose deadline is up to 3 months ahead of today, by due date, then ДДС before обр. 1 и обр. 6.
export function companyDeadlines({ company, rules, holidays, today }: DeadlinesInput): CompanyDeadline[] {
  const off = [...holidays];
  const end = deadlineWindowEnd(today);
  const out: CompanyDeadline[] = [];
  for (const code of LEGAL_DEADLINE_CODES) {
    // A monthly deadline is in the month after its period: the periods end with the month before the window ends.
    const last = monthIndex(end.slice(0, 7)) - 1;
    for (let i = monthIndex(company.startDate.slice(0, 7)); i <= last; i += 1) {
      const period = monthOf(i);
      const rule = versionFor(rules, code, period);
      if (rule === null || !applies(code, company, period)) continue;
      const due = dueDate(rule, period, off);
      if (due <= end) out.push({ ruleCode: code, ruleId: rule.id, period, dueDate: due });
    }
  }
  return out.sort((a, b) =>
    a.dueDate === b.dueDate ? LEGAL_DEADLINE_CODES.indexOf(a.ruleCode) - LEGAL_DEADLINE_CODES.indexOf(b.ruleCode) : a.dueDate < b.dueDate ? -1 : 1,
  );
}

// The periods of a reminder rule from the start month: every month that ends a quarter of `quarters`, or every December.
function reminderPeriods(rule: DeadlineRuleVersion, firstIndex: number): (index: number) => boolean {
  const formula = (rule.formula ?? {}) as { frequency?: unknown; quarters?: unknown };
  if (formula.frequency === 'yearly') return (i) => i % 12 === 11;
  const quarters = Array.isArray(formula.quarters) ? formula.quarters : [1, 2, 3, 4];
  return (i) => i >= firstIndex && (i % 12) % 3 === 2 && quarters.includes(((i % 12) + 1) / 3);
}

// The reminders of the company: for each reminder rule the first obligation from the month of its start date whose date
// is today or later (the earlier ones are past and have no mark "подадено" in M1). Приложение 9 only with employees and
// without a date. By date, Приложение 9 last.
export function companyReminders({ company, rules, holidays, today }: DeadlinesInput): CompanyReminder[] {
  const off = [...holidays];
  const first = monthIndex(company.startDate.slice(0, 7));
  const out: CompanyReminder[] = [];
  for (const code of REMINDER_CODES) {
    if (code === 'nssi_appendix_9') {
      const rule = versionFor(rules, code, today.slice(0, 7));
      if (company.hasEmployees && rule !== null) out.push({ ruleCode: code, ruleId: rule.id, period: null, dueDate: null });
      continue;
    }
    // Ten years of periods are more than enough to reach a date after today.
    for (let i = first; i < first + 120; i += 1) {
      const period = monthOf(i);
      const rule = versionFor(rules, code, period);
      if (rule === null || !reminderPeriods(rule, first)(i)) continue;
      const due = dueDate(rule, period, off);
      if (due >= today) {
        out.push({ ruleCode: code, ruleId: rule.id, period, dueDate: due });
        break;
      }
    }
  }
  return out.sort((a, b) => {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0;
  });
}
