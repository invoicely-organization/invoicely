// dashboard (L3): owns no tables; the only read across companies; uses L0, L1, L2, tasks.
// Why: ADR-011 Модули и собственост на данните. So far (INV-82) GET /workspaces/{workspaceId}/dashboard?q=: the
// companies of the user with name, ЕИК and role, through withWorkspaceReadTx. Import it only through this file.
export { DashboardModule } from './dashboard.module.js';
export type { Dashboard, DashboardCompany } from './dashboard.service.js';
