// The one place the api takes the time from (INV-94 К10). Code that needs "now" for a business rule (deadlines, the
// background jobs) asks the Clock, never Date.now() itself.
export class Clock {
  now(): Date {
    return new Date();
  }
}
