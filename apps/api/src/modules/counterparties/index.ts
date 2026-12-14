// counterparties (L1): owns counterparties, counterparty_ibans, vies_checks; uses workspaces, audit.
// The routes listCounterparties, createCounterparty,
// getCounterparty, updateCounterparty and checkCounterpartyVies of the registry (CounterpartiesService, by the rules of
// the contract; the check in VIES through common/registry, outside a transaction, kept in vies_checks), and
// counterpartiesQueries for the other modules: getForSnapshot (the recipient of an invoice and the last check in VIES)
// and exists. Import it only through this file.
export { CounterpartiesModule } from './counterparties.module.js';
export { CounterpartiesService } from './counterparties.service.js';
export * as counterpartiesQueries from './counterparties.queries.js';
export type { CounterpartySnapshot } from './counterparties.queries.js';
