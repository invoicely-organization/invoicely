// calendar (domain area 2, ADR-002 §2): dates as text, months, working days, the legal deadlines by rule (calendar.ts,
// INV-81, INV-83) and the deadlines and reminders of one company (company-deadlines.ts, INV-86). Pure: no database and
// no network.
export * from './calendar.ts';
export * from './company-deadlines.ts';
