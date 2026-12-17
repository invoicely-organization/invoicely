// common/db: the database client and the migrations at start, and the access to a
// company, read in the transaction of the work (`demandCompanyAccess` of the guard, `noCompanyAccess`).
// Infrastructure: it never imports a module.
export { Database } from './database.js';
export { demandCompanyAccess } from './company-access.interceptor.js';
export { noCompanyAccess } from './company-access.js';
export { DbModule } from './db.module.js';
export { runMigrations } from './migrations.js';
export { isForeignKeyViolation, isUniqueViolation } from './pg-errors.js';
export { uuidV7 } from './workspace-tx.js';
export type { WorkspaceTx, WorkspaceTxContext } from './workspace-tx.js';
export type { AiCompanyTx, CompanyTx, CompanyTxContext, SystemCompanyTx, SystemTx, WorkspaceReadTx } from './company-tx.js';
