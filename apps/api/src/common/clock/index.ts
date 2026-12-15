// common/clock: the one source of "now" in the api, the system clock, and the day in Sofia of a moment.
// Infrastructure: it never imports a module.
export { Clock, sofiaDate } from './clock.js';
export { ClockModule } from './clock.module.js';
