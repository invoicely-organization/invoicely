// common/clock: the one source of "now" in the api; in the test stack it starts at 30.11.2026, 10:00 Sofia time and the
// test-only routes (/api/v1/test/clock) set and move it (INV-94 К10, К11). Infrastructure: it never imports a module.
export { Clock, TEST_STACK_START } from './clock.js';
export { ClockModule } from './clock.module.js';
