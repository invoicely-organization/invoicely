import { ConsoleLogger } from '@nestjs/common';

// The log of the background jobs: one JSON line per entry (ADR-013 "Логове и наблюдение"). The external service that
// raises the alarms reads these lines (the service itself is ADR-013 "Отворено"): `event` says what happened, `queue`
// and `companyId` where. Never a name of a person or a company, an email or an ЕГН: an entry carries identifiers only,
// and the text of an error goes through `safeErrorText`.
export const jobLog = new ConsoleLogger('Jobs', { json: true });

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// An ЕГН or another long run of digits.
const LONG_NUMBER = /\d{10,}/g;
const ERROR_TEXT_MAX = 300;

// The text of an error for the log, without what could be personal data: emails and long numbers are masked, and the
// text is cut. The text of a database error names the constraint or the function, not the row.
export function safeErrorText(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(EMAIL, '[email]').replace(LONG_NUMBER, '[number]').slice(0, ERROR_TEXT_MAX);
}
