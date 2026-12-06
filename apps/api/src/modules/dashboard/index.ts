// dashboard (L3): owns no tables; the only read across companies; uses L0, L1, L2, tasks.
// Why: ADR-011 Модули и собственост на данните. GET /workspaces/{workspaceId}/dashboard?q=&state=&cursor= (the route
// getDashboard of the registry, INV-88; ADR-001 §8): the companies of the workspace the user has an access to, with
// name, ЕИК and role (companies, workspaces) and the state and the next action that tasks counted (company_states), the
// three counts, „Днес“, the deadlines and reminders of the next 30 days (tasksQueries) and the list by the filters, in
// pages of 100, through withWorkspaceReadTx. Import it only through this file.
export { DashboardModule } from './dashboard.module.js';
