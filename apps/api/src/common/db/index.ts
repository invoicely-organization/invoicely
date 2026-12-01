// common/db: the database client and the migrations at start (ADR-002 "3. Модули", ADR-013). Infrastructure: it never
// imports a module.
export { Database } from './database.js';
export { DbModule } from './db.module.js';
export { runMigrations } from './migrations.js';
export { isUniqueViolation } from './pg-errors.js';
export { uuidV7 } from './workspace-tx.js';
export type { WorkspaceTx, WorkspaceTxContext } from './workspace-tx.js';
export type { CompanyTx, CompanyTxContext, SystemCompanyTx, SystemTx, WorkspaceReadTx } from './company-tx.js';
