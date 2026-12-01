// The one place the api takes the time from (INV-94 К10). Code that needs "now" for a business rule (deadlines, the
// background jobs) asks the Clock, never Date.now() itself, so the test stack can set and move the time.
//
// In production and on staging the clock is the system clock. In the test stack (INVOICELY_TEST_STACK=true) it starts
// at 30.11.2026, 10:00 Sofia time when the api starts and runs on from there; the test-only routes set it and move it.
export const TEST_STACK_START = '2026-11-30T08:00:00.000Z'; // 30.11.2026, 10:00 in Sofia (EET, UTC+2)

export class Clock {
  // How far the clock is from the system clock, in ms; always 0 outside the test stack.
  private offsetMs: number;

  constructor(readonly adjustable: boolean) {
    this.offsetMs = adjustable ? Date.parse(TEST_STACK_START) - Date.now() : 0;
  }

  now(): Date {
    return new Date(Date.now() + this.offsetMs);
  }

  // The time is `at` now and runs on from it. Only in the test stack.
  set(at: Date): void {
    this.assertAdjustable();
    this.offsetMs = at.getTime() - Date.now();
  }

  // Moves the time forward by `ms`. Only in the test stack.
  advance(ms: number): void {
    this.assertAdjustable();
    this.offsetMs += ms;
  }

  private assertAdjustable(): void {
    if (!this.adjustable) throw new Error('The clock is the system clock: it is set only in the test stack');
  }
}
