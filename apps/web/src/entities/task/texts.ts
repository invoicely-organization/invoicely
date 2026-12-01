import type { DeadlineRuleCode, ReminderRuleCode } from './task-queries';

// Texts of the deadlines and the tasks of a company (ADR-001 "14. Текстове и език"; INV-86 К1–К3, К7, К22, К23). The
// days to a deadline come from the server (ADR-001 §6); here they only become words (ADR-001 §7).
export const taskTexts = {
  // „ДДС за 09.2026“ (the period as MM.YYYY).
  deadlineTitles: {
    vat_return: (period: string) => `ДДС за ${period}`,
    nra_forms_1_6: (period: string) => `обр. 1 и обр. 6 за ${period}`,
  } satisfies Record<DeadlineRuleCode, (period: string) => string>,
  // „ГДД за 2026“; „Авансова вноска по ЗКПО за I тримесечие на 2027“; Приложение 9 has no period.
  reminderTitles: {
    cit_annual_return: (year: string) => `ГДД за ${year}`,
    annual_financial_statements: (year: string) => `ГФО за ${year}`,
    cit_quarterly_advance: (year: string, quarter: string) => `Авансова вноска по ЗКПО за ${quarter} тримесечие на ${year}`,
    nssi_appendix_9: () => 'Приложение 9 към НОИ',
  } satisfies Record<ReminderRuleCode, (year: string, quarter: string) => string>,
  quarters: ['I', 'II', 'III', 'IV'],
  // The date of Приложение 9 depends on the sick leave (M9; КСО чл. 40а, т. 1).
  appendix9Due: 'до 10-о число на месеца след представен болничен',
  // „до 14.10.2026“; with the days: „до 14.10.2026 · изтекъл преди 47 дни“.
  due: (date: string) => `до ${date}`,
  dueWithDays: (date: string, days: string) => `до ${date} · ${days}`,
  // ADR-001 §7 and the task: „изтекъл преди 14 дни“, „днес“, „утре“, „срок след 2 дни“.
  overdueDays: (n: number) => (n === 1 ? 'изтекъл преди 1 ден' : `изтекъл преди ${String(n)} дни`),
  today: 'днес',
  tomorrow: 'утре',
  daysAhead: (n: number) => `срок след ${String(n)} дни`,
  // The next step of „Задачи“: „ДДС за 09.2026, изтекъл преди 47 дни“ (К17).
  sentence: (title: string, days: string) => `${title}, ${days}`,
  // The chips (К22, К23).
  overdue: 'изтекъл',
  dueSoon: 'до 3 дни',
  reminder: 'напомняне',
  // The muted line of a task from a finding (К23).
  finding: 'находка',
  // The label of a group: the month of the due date, „Октомври 2026“ (К22).
  months: [
    'Януари',
    'Февруари',
    'Март',
    'Април',
    'Май',
    'Юни',
    'Юли',
    'Август',
    'Септември',
    'Октомври',
    'Ноември',
    'Декември',
  ],
  monthOf: (month: string, year: string) => `${month} ${year}`,
} as const;
