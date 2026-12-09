// common/clock: the one source of "now" in the api, the system clock (INV-94 К10). Infrastructure: it never imports a
// module.
export { Clock } from './clock.js';
export { ClockModule } from './clock.module.js';
