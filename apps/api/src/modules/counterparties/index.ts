// The check in VIES runs outside a transaction (it may take seconds) and is kept in vies_checks.
export { CounterpartiesModule } from './counterparties.module.js';
export { CounterpartiesService } from './counterparties.service.js';
export * as counterpartiesQueries from './counterparties.queries.js';
export type { CounterpartySnapshot } from './counterparties.queries.js';
