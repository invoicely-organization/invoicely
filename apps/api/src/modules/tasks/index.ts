// tasks (L3): owns deadlines, tasks, company_states; queues tasks.nightly, tasks.refresh; uses L0, L1, L2.
// Why: ADR-011 Модули и собственост на данните; the rules are ADR-010 "Задачи" and "Приоритет по законовия срок". So far
// (INV-86): the legal deadlines of a company from its start date to 3 months ahead (ДДС, обр. 1 и обр. 6, by the rules
// of periods and @invoicely/domain/calendar), one task per open deadline and per open finding (checks hands the
// findings over with applyFindings), company_states.refreshed_at, the handlers of tasks.refresh (sent only through
// Jobs.enqueueCompanyRefresh of common/jobs) and tasks.nightly, and GET /companies/{companyId}/deadlines, /tasks,
// /state and POST /companies/{companyId}/refresh („Провери сега“). Import it only through this file.
export { TasksModule } from './tasks.module.js';
export { TasksService } from './tasks.service.js';
export type { OpenFinding } from './tasks.service.js';
