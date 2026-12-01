// counterparties (L1): owns counterparties, counterparty_ibans, vies_checks; uses workspaces, audit.
// Why: ADR-011 Модули и собственост на данните. INV-143: the routes listCounterparties, createCounterparty,
// getCounterparty, updateCounterparty and checkCounterpartyVies of the registry (CounterpartiesService, by the rules of
// the contract of INV-132; the check in VIES through common/registry, outside a transaction, kept in vies_checks), and
// counterpartiesQueries for the other modules: getForSnapshot (the recipient of an invoice and the last check in VIES)
// and exists. Import it only through this file.
export { CounterpartiesModule } from './counterparties.module.js';
export { CounterpartiesService } from './counterparties.service.js';
export * as counterpartiesQueries from './counterparties.queries.js';
export type { CounterpartySnapshot } from './counterparties.queries.js';
