// The one place the api takes the time from. Code that needs "now" for a business rule (the start date of a company,
// the date of issue, the background jobs) asks the Clock, never Date.now() itself.
export class Clock {
  now(): Date {
    return new Date();
  }
}

// The day in Bulgaria of a moment, 'YYYY-MM-DD': 30.11.2026, 22:30 UTC is 01.12.2026.
export function sofiaDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
