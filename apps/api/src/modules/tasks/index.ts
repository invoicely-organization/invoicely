// tasks (L3): owns deadlines, tasks, company_states; queues tasks.nightly, tasks.refresh; uses L0, L1, L2.
// Why: ADR-011 Модули и собственост на данните; the rules are ADR-010 "Задачи" and "Приоритет по законовия срок". So far
// (INV-86): the legal deadlines of a company from its start date to 3 months ahead (ДДС, обр. 1 и обр. 6, by the rules
// of periods and @invoicely/domain/calendar), one task per open deadline and per open finding (checks hands the
// findings over with applyFindings), company_states.refreshed_at, the handlers of tasks.refresh (sent only through
// Jobs.enqueueCompanyRefresh of common/jobs) and tasks.nightly, and GET /companies/{companyId}/deadlines, /tasks,
// /state and POST /companies/{companyId}/refresh („Провери сега“). INV-88: company_states also holds the state of the
// company for the dashboard (written at the end of every refresh and of every handover of findings), and tasksQueries
// gives the dashboard the states and the deadlines and reminders of the next days across the companies of a workspace.
// INV-221: the first GET /me of a day in a workspace sends one tasks.refresh and the checks for each of its companies
// not refreshed that day (the work of the day, registered with DailyWork of common/jobs; migration 0027 reads them).
// Import it only through this file.
export { TasksModule } from './tasks.module.js';
export * as tasksQueries from './tasks.queries.js';
export type { CompanyStateView, UpcomingGroup } from './tasks.queries.js';
export { TasksService } from './tasks.service.js';
export type { OpenFinding } from './tasks.service.js';
