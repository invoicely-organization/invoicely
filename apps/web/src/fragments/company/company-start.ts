import { companyStartSchema } from '@invoicely/shared';
import { todaySofia } from '../../helpers/date';

/** What stops "Дата на старт" and "Регистрирана на" from being saved today, field by field (INV-83 К9, К10). */
export interface StartDateIssues {
  readonly startDate?: string | undefined;
  readonly registeredOn?: string | undefined;
}

// The rules of packages/shared, the same as the api's, on the day in Bulgaria, with the texts of the screen. Both
// dates are dates ('YYYY-MM-DD'); an empty field or a wrong text is said by the field itself (DateInput, "Задължително
// поле"). Used by "Добави фирма" and by the card.
export function startDateIssues(startDate: string, registeredOn: string | null): StartDateIssues {
  const issues = companyStartSchema(todaySofia()).safeParse({ startDate, registeredOn }).error?.issues ?? [];
  const first = (field: keyof StartDateIssues) => issues.find((issue) => issue.path[0] === field)?.message;
  return { startDate: first('startDate'), registeredOn: first('registeredOn') };
}
