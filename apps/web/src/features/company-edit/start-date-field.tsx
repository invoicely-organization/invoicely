import { companyStartSchema, START_DATE_ISSUES } from '@invoicely/shared';
import { DateInput, FormField } from '../../shared/components';
import { formatDate, todaySofia } from '../../shared/date';
import { companyEditTexts as t } from './texts';

// The text under "Дата на старт" for what stops a new start date (INV-83 К9), undefined when nothing does: the schema of
// packages/shared, the same rules as the api's. On the card "Регистрирана на" is not a field, so a start date before it
// is said under the start date, with that date.
export function startDateError(startDate: string, registeredOn: string | null): string | undefined {
  const [issue] = companyStartSchema(todaySofia()).safeParse({ startDate, registeredOn }).error?.issues ?? [];
  if (issue === undefined) return undefined;
  if (issue.path[0] === 'registeredOn' && registeredOn !== null) return t.startDateBeforeRegistered(formatDate(registeredOn));
  return issue.message;
}

interface StartDateFieldProps {
  readonly value: string;
  // The company has records: the date is only shown, with the note why (INV-83 К8).
  readonly locked: boolean;
  readonly error: string | undefined;
  readonly onChange: (value: string) => void;
}

// "Дата на старт" on the card of a company (INV-83 К7, К8): changed while the company has no records; then its months
// and its fiscal year are made again. With records it is read only.
export function StartDateField({ value, locked, error, onChange }: StartDateFieldProps) {
  return (
    <FormField
      name="startDate"
      label={t.startDate}
      hint={locked ? START_DATE_ISSUES.START_DATE_LOCKED.message : undefined}
      error={locked ? undefined : error}
    >
      <DateInput value={value === '' ? null : value} disabled={locked} onChange={(v) => onChange(v ?? '')} />
    </FormField>
  );
}
