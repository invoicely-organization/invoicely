// checks (L3): owns findings; queues checks.run, checks.ai-review, checks.dead-letter; uses L0, L1, L2, tasks.
// Why: ADR-011 Модули и собственост на данните; the rules are ADR-010. So far (INV-84): the handler of checks.run (the
// checks of packages/domain on the data of the company, reconciled with the stored findings by the stable key), the
// handler of checks.dead-letter (the finding job.failed and the line in the log), GET /companies/{companyId}/findings
// (the open findings) and POST /companies/{companyId}/findings/{findingId}/dismiss (with a reason). checks.run is sent
// only through Jobs.enqueueChecks of common/jobs. INV-86: every run, dismissal and job.failed hands the open findings
// over to tasks (TasksService.applyFindings), and a run ends with the refresh of the company. Import it only through
// this file.
export { ChecksModule } from './checks.module.js';
export { ChecksService } from './checks.service.js';
export type { FindingView } from './checks.service.js';
export type { FindingsList } from './checks.controller.js';
