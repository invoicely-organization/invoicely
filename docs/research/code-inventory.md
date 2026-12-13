# Какво има в кода и кое е останало от стария процес (INV-232)

Research for the Wayfinder map INV-231. **Facts only, no verdicts**: a later ticket decides what stays, gets fixed,
gets restructured or goes.

- Snapshot: `origin/main` at `1512a84` (13.12.2026).
- Sources: the code itself. Every claim below points to a path in the repo. Sizes come from `git ls-files` + `wc -l`.
- Not read: `.env*`, `node_modules`, `dist`, `.next`, `coverage`, lock files.
- Context, the new v1 scope: login; a person who creates and manages one or more of their own companies; sales
  invoices with lines and counterparties; expenses from AI-scanned received invoices.

## 0. The whole repo at a glance

| Area | Files | Lines (approx.) | What |
| --- | --- | --- | --- |
| `apps/web/src` | 718 | 37 200 | React + Vite SPA. 432 files / 15 500 lines of these are the generated client (`services/generated`), 29 files / 2 700 lines MSW mocks (`services/mocks`), 103 files / 6 500 lines UI kit (`components`) |
| `apps/api/src` | ~140 | ~10 500 | NestJS, 12 modules + `common/` infrastructure |
| `apps/api/scripts/samples` + `apps/api/fixtures` | 7 + 11 | ~1 250 + PDFs | Generator of made-up incoming documents (PDF/PNG) for the AI document work ("M3") |
| `packages/db` | 113 | src 1 230, SQL 3 020 (41 migrations), meta snapshots ~95 000 (generated) | Drizzle schema of 32 tables in schema `app`, hand-written RLS migrations, reference data |
| `packages/domain` | 21 | 1 515 | Pure functions: calendar/deadlines, money, VAT of an invoice, a check, the company summary |
| `packages/shared` | 42 | src 5 064, `openapi.json` 19 863 (generated) | The contract: Zod schemas of 66 routes, enums, error codes, OpenAPI build |
| `docs/sources` | 30 | long | Raw pre-13.12 material: Discovery, ADR-001…013, Речник, law, sketches |
| `docs/agents` | 3 | ~100 | The Matt Pocock skills config (Linear, labels, domain docs) |
| root + `tools`, `scripts`, `fixtures`, `.github` | ~25 | — | CI, Render, Docker, seed of staging, TR trial, VAT etalons |

Tests (all, 13 files): see §8. Storybook: 26 stories, all on generic UI parts in `apps/web/src/components`; none on
fragments or screens.

Architecture shape (facts from `.dependency-cruiser.mjs`, `eslint.config.mjs`): web is `app/routes` → `screens/*` →
`fragments/*` → `components/*` + `services/*` (TanStack Router + TanStack Query, generated Orval client, no global
store). The api is NestJS modules with levels L0..L3 (`.dependency-cruiser.mjs` `MODULES`), Drizzle only in
`*.repository.ts`/`*.queries.ts`, every request in a transaction scoped to one company with Postgres RLS
(`apps/api/src/common/db/company-tx.ts`, `workspace-tx.ts`). Long work goes through pg-boss queues
(`apps/api/src/common/jobs/queues.ts`). The api runs the migrations itself on start (`apps/api/src/common/db/migrations.ts`).

---

## 1. Вход, потребители, кантори (login / users / workspaces / team)

**Concepts.** A user (`users`, id = Supabase Auth id), a „Кантора“ (`workspaces`, the accountant's office), its
members (`workspace_members`, role + `all_companies`), invitations (`invitations`: to the team as accountant, or as
`company_owner` of one company; only a token hash kept, 7 days, one use), and „Достъп до фирма“ (`company_access`:
one user, one company, a role; RLS and the api guard check only this table). The first `GET /me` creates the user,
an own workspace and the owner membership in one transaction (`tools/staging/seed.mjs` header,
`apps/api/src/modules/workspaces/workspaces.service.ts`).

**DB.** `packages/db/src/workspaces/schema.ts` (120 lines: `users`, `workspaces`, `workspace_members`, `invitations`,
`company_access`). Migrations `0000`, `0001_closed_database.sql` (306 lines: roles `app_owner`, `app_api`,
`app_worker`, `audit_writer`, closed schema `app`, empty `public`, audit partitions), `0005` (empty file),
`0006_registration_workspace.sql`, `0008_companies_access_rls.sql`, `0009_invitations.sql`, `0010_team_rls.sql`
(180 lines). Role check script: `packages/db/scripts/check-roles.ts` (166).

**API.** Auth: `apps/api/src/common/auth/*` (8 files, 219 lines): Supabase JWT verified through JWKS
(`supabase-jwt.verifier.ts`), a global guard, `@Public()`, `login-audit.ts`. Module `workspaces`
(8 files, 1 058 lines; `workspaces.service.ts` 404, `workspaces.repository.ts` 401). Routes:
`GET /me`, `GET|PATCH /workspaces/{id}`, `GET /workspaces/{id}/members`, `DELETE /workspaces/{id}/members/{userId}`,
`GET|POST /workspaces/{id}/invitations`, `DELETE /workspaces/{id}/invitations/{id}`, `POST /invitations/{token}/accept`.

**Web.** Screens `login`, `registration`, `invitation`, `workspace` (rename), `team`; routes `login.tsx`,
`register.tsx`, `invitation.tsx`, `workspace.tsx`, `workspace-team.tsx`. Fragments `auth/` (5 files, 203 lines),
`team/` (4, 277), `workspace/` (1, 137). Supabase client only in `apps/web/src/helpers/auth` (3 files, 181 lines).

**Shared.** `packages/shared/src/api/workspaces.ts` (76), `team.ts` (149).

**Tests/Storybook.** None for this area.

## 2. Фирми (companies), company move, dashboard

**Concepts.** „Фирма“ (`companies`): ЕИК (once per workspace), name, VAT number and VAT registered from/to, address in
parts, phone, email, „Дата на старт“, „Регистрирана на“, `settings.hasEmployees`. Created from the ЕИК with data
from VIES (`apps/api/src/common/registry/vies.client.ts`, `GET /registry/eik/{eik}`). „Преместване на фирма“
(`company_transfers`): move a company into another person's workspace (request / cancel / accept / decline). The
dashboard „Всички фирми“ reads `company_states` (red/yellow/green, next action, nearest deadline, counts).

**DB.** `packages/db/src/companies/schema.ts` (143: `companies`, `bank_accounts`, `company_transfers`). Migrations
`0007_companies.sql`, `0008`, `0019_company_transfers_operations.sql`, `0020_company_transfers_rls.sql` (186),
`0025_company_states_dashboard.sql`, `0026_dashboard_rls.sql`.

**API.** Module `companies` (13 files, 1 476 lines, incl. bank accounts and transfers):
`companies.service.ts` (226), `company-transfers.service.ts` (206), `companies.records.ts` (asks "does the company have
records", always "no" today). Creating a company also builds its chart of accounts, periods and fiscal year (§7).
Module `dashboard` (4, 183). Routes: `POST /workspaces/{id}/companies`, `GET|PATCH /companies/{id}`,
`GET /registry/eik/{eik}`, transfers: `POST|GET /companies/{id}/transfers`, `POST /companies/{id}/transfers/{id}/cancel`,
`GET /workspaces/{id}/transfers`, `POST /workspaces/{id}/transfers/{id}/accept|decline`; `GET /workspaces/{id}/dashboard`.

**Web.** Screens `home`, `first-company`, `company-new`, `company-card`, `dashboard`, `app-layout`; fragments
`company-create/` (4, 392: ЕИК step, VIES result, data step), `company-edit/` (2, 341), `company/` (5, 162),
`company-nav/` (3, 292), `company-switch/` (3, 232), `company-transfer/` (3, 271), `dashboard/` (5, 391).

**Domain.** `packages/domain/src/tasks/company-summary.ts` (139: the state of a company, dashboard order).

**Shared.** `companies.ts` (188), `company-start.ts` (64), `transfers.ts` (165), `dashboard.ts` (124), `eik.ts`,
`registry.ts`, `countries.ts`, `transliteration.ts`.

**Tests/Storybook.** None specific (the `firm-dot`, `firm-pill`, `kpi-tile` stories are generic UI).

## 3. Контрагенти (counterparties)

**Concepts.** „Контрагент“ of a company (client or supplier): person or company, country, ЕИК/VAT number once per
company, address in parts, IBANs (`counterparty_ibans`), VIES checks kept as evidence (`vies_checks`, insert-only),
`id_type` for SAF-T.

**DB.** `packages/db/src/counterparties/schema.ts` (109). Migrations `0023_counterparties.sql`,
`0024_counterparties_rls.sql` (118), `0040_search_latin.sql`.

**API.** Module `counterparties` (6 files, 578). Routes: `GET|POST /companies/{id}/counterparties`,
`GET|PATCH /companies/{id}/counterparties/{id}`, `POST /companies/{id}/counterparties/{id}/vies-check`.

**Web.** Screens `counterparties`, `counterparty-new`, `counterparty-card`; fragments `counterparties/` (5 files,
1 342 lines: form, fields, picker used inside the invoice). Route `counterparties.tsx`.

**Shared.** `counterparties.ts` (513), `iban.ts` (91).

**Tests/Storybook.** None.

## 4. Банкови сметки (bank accounts)

**Concepts.** „Банкова сметка“ of a company: IBAN (once per company), currency, bank code/name, one default; each
points to its own sub-account of 503 (EUR) or 504 (other currency) in the company's chart.

**DB.** `bank_accounts` in `packages/db/src/companies/schema.ts`; migrations `0017_bank_accounts.sql`,
`0018_bank_accounts_rls.sql`.

**API.** In module `companies`: `bank-accounts.controller.ts` / `.service.ts` (160) / `.repository.ts` (122). Routes
`GET|POST /companies/{id}/bank-accounts`, `PATCH|DELETE /companies/{id}/bank-accounts/{id}`. Removing an account
deletes its sub-account through `apps/api/src/modules/chart/chart.service.ts`.

**Web.** Fragment `bank-accounts/` (2 files, 435), shown as a section of the company card (`/c/$companyId#bank-accounts`).

**Shared.** `bank-accounts.ts` (148).

**Tests/Storybook.** None.

## 5. Фактури и номерация (sales invoices, products, numbering)

**Concepts.**
- „Документ“ (`documents`, `document_lines`): built for incoming and outgoing documents (direction, source,
  status, totals source `lines|printed`), but today only outgoing invoices issued on the platform are written: a draft
  (no number) → „Издай“ → status `ready` with number, `issued_at`, snapshots of both sides, totals and PDF; a DB
  trigger freezes an issued document. Lines carry the VAT treatment, cents, numeric(18,4) quantity/price;
  `category_id`, `posting_rule_id`, `vehicle_id` columns are waiting for later tables.
- „Поредица“ (`number_sequences`, `issued_numbers`): one per company and kind, 10-digit numbers, a start number must be
  set before numbering, numbers never deleted (void keeps a row), origins `platform|external|import`.
- „Продукт“ (`products`): goods/service with code, unit, CN code for SAF-T; stopped, never deleted.
- Reference tables `document_kinds`, `vat_treatments` (rates, grounds, VAT-return cells).
- PDF of an issued invoice made with pdfkit and DejaVu fonts (`apps/api/src/modules/invoicing/invoice-pdf.ts`,
  `apps/api/assets/fonts`), through queue `invoicing.pdf`, stored as a file (§6).

**DB.** `packages/db/src/documents/schema.ts` (208), `invoicing/schema.ts` (76). Migrations
`0028_invoicing_sequences.sql`, `0029_…_rls.sql`, `0030_products.sql`, `0031_…_rls.sql`,
`0034_sales_reference_tables.sql`, `0035`, `0036_ref_document_kinds_vat_treatments.sql`, `0037_documents.sql` (96),
`0038_documents_rls.sql` (181), `0039_documents_requested_number.sql` (1 line). Data:
`packages/db/reference/document_kinds.json`, `vat_treatments.json` (246).

**API.**
- Module `invoicing` (12 files, 1 543): `issued-invoices.service.ts` (509), `invoice-pdf.ts` (214),
  `invoice-snapshots.ts`, `invoicing.service.ts` (sequences), `invoicing.jobs.ts` (PDF job). Routes:
  `GET|POST /companies/{id}/issued-invoices`, `POST …/issued-invoices/preview`, `GET|PATCH …/issued-invoices/{id}`,
  `POST …/issued-invoices/{id}/issue`, `GET …/issued-invoices/{id}/pdf`; `GET /companies/{id}/sequences`,
  `PATCH /companies/{id}/sequences/{kind}`.
- Module `documents` (8 files, 833): the products (`documents.controller.ts` mounts `GET|POST /companies/{id}/products`,
  `GET …/products/next-code`, `GET|PATCH …/products/{id}`) and `issued-documents.repository.ts` (320) /
  `issued-documents.service.ts`, the only writer of `documents` for the invoicing module.
- `GET /companies/{id}/vat-treatments` is mounted in module `chart` (`chart.controller.ts`).

**Web.** Screens `sales` (176: list), `invoice-new`, `invoice-edit`, `invoice` (view), `products` (134), `numbering`;
fragments `invoices/` (6 files, 1 691: form, fields, values, the invoice as a document), `products/` (8, 594),
`sequences/` (3, 188). Routes `sales.tsx`, `products.tsx`, `numbering.tsx`.

**Domain.** `packages/domain/src/vat/invoice.ts` (91), `vat/sales-treatments.ts` (67), `money/money.ts` (73).

**Shared.** `issued-invoices.ts` (428), `sequences.ts` (126), `products.ts` (240), `reference.ts` (91),
`primitives.ts`, `enums.ts` (182).

**Tests.** This is where almost all tests are: `packages/domain/src/vat/{invoice,sales-treatments,vat}.test.ts`,
`packages/domain/src/money/money.test.ts`, `packages/shared/src/api/{issued-invoices,invoice-number,sequences}.test.ts`,
`packages/db/sales-reference.test.ts`, `apps/api/src/modules/invoicing/invoice-pdf.test.ts`,
`apps/web/src/fragments/invoices/invoice-values.test.ts`, `apps/web/src/helpers/money.test.ts`. Storybook: none.

## 6. Документи / разходи / файлове (incoming documents, expenses, files)

**What exists in each layer is uneven:**

| Piece | Contract (`packages/shared`) | API (`apps/api`) | Web screen | Web mock (MSW) | DB |
| --- | --- | --- | --- | --- | --- |
| Upload a document, AI extraction job (`POST /companies/{id}/files/upload-url`, `POST /companies/{id}/documents`, `GET …/jobs/{jobId}`) | `document-upload.ts` (199), `jobs.ts` | only `GET …/jobs/{jobId}` (`common/jobs/jobs.controller.ts`) | none | `document-upload.mocks.ts` (160) | `files`, `operations` exist |
| Work screen of a document (`GET|PATCH …/documents/{id}`, `/confirm`, `/next`, `/void`) | `documents.ts` (424), `document-bricks.ts` | none | none (nav item `documents` is `enabled: false` in `apps/web/src/fragments/company-nav/company-nav-items.ts`) | `document.ts` (640) | `documents`, `document_lines` (outgoing only used) |
| Expense without a document (`POST …/documents/manual`) | `document-upload.ts` | none | none | `document-manual.mocks.ts` | — |
| Categories of a line (`GET …/categories`) | `documents.ts` | none | none | `categories.ts` | no table |
| Company memory, remembered supplier category (`GET …/company-memory`, `DELETE …/company-memory/{id}`) | `company-memory.ts` (82) | none | none | `company-memory.ts` (119) | no table |
| FX rate (`GET …/fx-rates`) | `reference.ts` | none | none | `fx-rates.mocks.ts` | no table |
| File download URL (`GET …/files/{id}/download-url`) | `reference.ts` | yes, module `files` | used by the invoice PDF | `files.mocks.ts` | `files` |

So: 12 of the 66 contract routes have no api implementation; all of them are this area (documents, upload, manual,
categories, company memory, fx rate). They exist in the contract, the generated client and the MSW mocks
(`pnpm dev:mock`).

**Files.** `files` table (`packages/db/src/files/schema.ts`, 26; migrations `0032`, `0033`): one file per company and
sha256, never changed or deleted. Module `files` (12 files, 472): storage drivers `supabase.storage.ts` and
`local.storage.ts` (+ `local-files.controller.ts` for a local run), selected by `FILES_DRIVER`.

**Samples for the AI work.** `apps/api/scripts/samples/*` (generate.ts, data.ts 325, pdf.ts 226, receipt.ts,
schema.ts, `samples.test.ts` 444) generate `apps/api/fixtures/documents/samples/*.pdf|png` + `samples.json` (made-up
invoices: fuel, telecom, EU, wrong total, unreadable, cash receipt…). `README.md` §„Примерни документи“ describes them
as binding for „M3“. `fixtures/etalons/vat/firma-a-2026-05/*` holds anonymised real VAT files (DEKLAR/POKUPKI/PRODAGBI)
for a future VAT-file generator; no code reads them today.

**Checks referencing AI.** `findings.source` can be `ai` (`packages/db/src/checks/schema.ts`, comment "M3").

## 7. Outside the new v1 (things the code has beyond login/companies/invoices/expenses)

| Thing | DB | API | Web | Domain / other | Size |
| --- | --- | --- | --- | --- | --- |
| Периоди и финансови години (`periods` per company/kind/month with `locked_at`; `fiscal_years`) | `periods/schema.ts` (84), `0011_start_periods_chart.sql`, `0012`, `0014_start_backfill.sql` | module `periods` (6, 194): `GET /companies/{id}/periods` | screen `company-periods` (read only) | `domain/calendar/calendar.ts` (`companyPeriods`, `firstFiscalYear`) | small |
| Сметкоплан (`chart_templates` reference from БАЛАНС/НАП, `chart_accounts` per company, built at company creation) | `chart/schema.ts` (88), `0013_ref_chart_templates.sql` (226), `reference/chart_templates.csv` (218) + `.check.md` | module `chart` (6, 357): `GET /companies/{id}/chart-accounts` (+ vat-treatments) | screen `company-chart` (read only) | — | medium |
| Законови срокове и задачи (`deadline_rules`, `holidays` reference; `deadlines`, `tasks`, `company_states`) | `periods/schema.ts`, `tasks/schema.ts` (125), `0003`, `0004_ref_deadline_rules_holidays_2026_2027.sql`, `0021_tasks_deadlines.sql`, `0022_tasks_operations_rls.sql` (145), `reference/deadline_rules.json`, `holidays.json` | module `tasks` (8, 803): `GET /companies/{id}/deadlines|tasks|state`, `POST /companies/{id}/refresh`; queues `tasks.refresh`, `tasks.nightly` (cron 02:00) | screens `company-tasks`, `company-deadlines`; fragments `tasks/` (4, 230); dashboard tiles | `domain/calendar/*` (calendar 267, company-deadlines 181), `domain/tasks/*` | large |
| Проверки / находки (`findings` with severity and life cycle; first check `company.missing-invoice-data`) | `checks/schema.ts` (73), `0015_findings.sql`, `0016_findings_jobs_rls.sql` (145) | module `checks` (7, 491): `GET /companies/{id}/findings`, `POST …/findings/{id}/dismiss`; queues `checks.run`, `checks.dead-letter` | fragments `findings/` (3, 134) on the company card | `domain/checks/*` + its test | medium |
| Jobs / операции (pg-boss queues, `operations` table, daily work) | `jobs/schema.ts` (40) | `common/jobs/*` (11, 734): `jobs.ts` 307, `queues.ts` 116, `GET /companies/{id}/jobs/{id}` | `services/job-polling.ts` | — | medium |
| Одит (`audit_log`, monthly partitions, trigger on every table) | `audit/schema.ts` (30, not generated by drizzle-kit), `0001`, `0027_audit_spare_part_daily_refresh.sql` (143) | module `audit` (4, 46): queue `audit.partitions` (monthly cron) | — | — | small code, big SQL |
| Idempotency (`idempotency_keys`, 7 days, `Idempotency-Key` header) | `idempotency/schema.ts` (22) | `common/idempotency/*` (2, 151); queue `jobs.cleanup` | `services/use-intent.ts` | — | small |
| Optimistic versions (`version`, `updated_by`, 409 VERSION_CONFLICT) on editable rows | `app-schema.ts` `editableRowColumns()` | every service | `components/version-conflict*.ts(x)` | — | cross-cutting |
| Reference-table framework (versioned rows, `valid_from/to`, never UPDATE) | `0003_reference_framework.sql` (99), `src/reference-tables.ts` | `common/reference/in-force.ts` | — | `packages/db/scripts/check-reference.ts` (177), `check-reference-migrations.ts` (106, in CI) | medium |
| Кантора/team model: several accountants, invitations, `company_owner`, company move between workspaces | §1, §2 | §1, §2 | §1, §2 | — | large (≈ 2 500 api lines + web) |
| Health, keep-awake | — | `common/health` (`/health`, `/health/ready`) | `services/keep-api-awake.ts` | — | small |
| TR (Търговски регистър) trial | — | — | — | `scripts/tr-trial/*` (README, `tr-trial.mjs`, sample XML), outside apps/packages | small |

## 8. Tests and Storybook, per area

| Area | Tests | Storybook |
| --- | --- | --- |
| Login/users/workspaces/team | none | none |
| Companies, dashboard, transfers | none | none (generic `firm-*`, `kpi-tile` only) |
| Counterparties | none | none |
| Bank accounts | none | none |
| Invoices, numbering, products, VAT, money | 11 files (listed in §5) | none |
| Documents/expenses/files | `apps/api/scripts/samples/samples.test.ts` (checks the generated samples) | none |
| Periods, chart, tasks, deadlines, jobs, audit | none (calendar code has no test) | none |
| Checks | `packages/domain/src/checks/company-missing-invoice-data.test.ts` | none |
| UI kit `apps/web/src/components` | none | 26 `*.stories.tsx` of 103 files (`apps/web/.storybook/`) |

`vitest.config.ts` runs `packages/**/*.test.ts` and `apps/**/*.test.{ts,tsx}`; its header and the CI header say the
project keeps only "the tests of the money" (decision of 09.12.2026), and e2e/Playwright were removed then.

---

## 9. Leftovers of the old process

Search patterns used (with `git grep -P`, excluding generated files): `agent-runner`, `Чака Йоан`,
`invoicely-agents`, `[Ss]taging`, `\bM(1[01]|[0-9])\b`, `ADR-0(0[0-9]|1[0-3])`, `INV-[0-9]+`, `Agent notes`,
`agents?`, `Йоан|Yoan`, `Константин`, `Речник`, `linear.app`, `К[0-9]+` criteria. **`agent-runner`: 0 hits.**

### 9.1 Counts in code comments (outside `docs/sources`)

| Reference | Files | Hits | Where |
| --- | --- | --- | --- |
| Old ADR numbers `ADR-001…013` (often with § and section names) | 381 | ~1 200 | api 120 files, web 158, db 45, shared 34, domain 15, plus `.dependency-cruiser.mjs` (18, the module table "is the data of ADR-011"), `eslint.config.mjs` (16, rule messages cite ADR-001/ADR-011), `Dockerfile`, `render.yaml`, `README.md`, `.github/workflows/ci.yml`, `scripts/check-fragment-folders.mjs` |
| Old Linear issue numbers `INV-<n>` (INV-64 … INV-230) and acceptance criteria `К1…К23` | 389 | ~1 080 | api 97, web 190, db 38, shared 37, domain 15; also `.gitignore`, `.gitleaksignore`, `eslint.config.mjs` (11), `Dockerfile`, `render.yaml`, `README.md`, `tools/staging/seed.mjs`, `scripts/*` |
| Milestones `M1…M11` ("read only in M1", "comes with M3/M4/M6/M9/M11") | 42 | ~65 | api 9 files (e.g. `modules/chart/chart.controller.ts`, `companies/companies.records.ts`, `tasks/tasks.service.ts`, `checks/checks.service.ts`), web 8, db 11 (incl. migrations 0008, 0018, 0024, 0036 and `reference/deadline_rules.json` sources "Етапите на v1, M1"), shared 11 (`errors.ts`, `document-bricks.ts`, `chart.ts`, `periods.ts`, `tasks.ts`, …), domain 2, `README.md` (§„Примерни документи“), `apps/api/scripts/samples/data.ts` |
| "Agent notes" of old issues cited as a source | 12 | ~22 | `apps/api/scripts/samples/samples.test.ts`, `apps/api/src/common/validation/index.ts`, `apps/api/src/modules/workspaces/workspaces.service.ts`, `packages/domain/src/checks/company-missing-invoice-data.test.ts`, `packages/domain/src/vat/vat.test.ts`, `packages/shared/src/api/sequences.test.ts`, `packages/shared/src/api/transfers.ts`, `packages/db/sales-reference.test.ts`, `packages/db/reference/chart_templates.check.md`, `tools/staging/seed.mjs`, 2 in web |
| "Речник" (the old glossary) cited as the source of a term | 9 | ~14 | `packages/db/src/{workspaces,companies,counterparties,invoicing,checks,tasks,jobs,chart}/schema.ts`, `packages/shared` (1) |
| Named people as process gates (Йоан / Yoan / Константин) | ~12 | ~45 | `.github/CODEOWNERS` ("Yoan reviews every change the agents propose"), `.github/workflows/ci.yml` header, `render.yaml` ("Yoan creates the services…; agents do not deploy"), `vitest.config.ts`, `scripts/check-fragment-folders.mjs`, `fixtures/etalons/README.md` ("промяна само с одобрение на Йоан, сумите ги потвърждава Константин"), `packages/db/reference/*` and `packages/db/sales-reference.test.ts` (Konstantin's table, 28 hits in 6 db files), `README.md` |
| Old doc names cited ("Етапите на v1", "Регресионни сценарии (E2E)", "Договор" tasks, seed „Кантора Документи“) | ~8 | — | `packages/domain/src/calendar/company-deadlines.ts`, `packages/shared/src/api/tasks.ts`, `packages/db/reference/deadline_rules.json`, `tools/staging/seed.mjs`, `apps/api/scripts/samples/data.ts`, `packages/shared/src/api/routes.ts` ("Договор", INV-106), `README.md` §„Договор“ |

### 9.2 Specific files, scripts and config

| Path | What it references |
| --- | --- |
| `README.md:157` | "Агентите, които го изграждат, са в отделното repo `invoicely-agents`. Документацията (Discovery, етапи, спецификации, ADR) е в Linear." |
| `README.md` §„Staging“ (lines 109–157) | Render staging setup, secrets set by Yoan on 30.11.2026, `pnpm seed:staging` after each deploy, SMTP note |
| `README.md` §„Примерни документи“ (88–107) | Samples "binding for M3" |
| `README.md` §„Договор“ (63–87) | The contract workflow of the "Договор" tasks |
| `docs/agents/issue-tracker.md:21` | Lists INV status **„Чака Йоан“**; also mentions the `Роля` labels and the `>>> Agent notes` convention |
| `CLAUDE.md:37`, `docs/agents/domain.md` | Point to `GLOSSARY.md` and `docs/adr/` at the root; **neither exists yet** on main |
| `.github/CODEOWNERS` | `* @futurex-coder`, comment "Yoan reviews every change the agents propose" |
| `.github/workflows/ci.yml` header | INV-64; "Agents cannot change workflows (the bot has no Workflows permission and the role guard locks .github/)"; decision of 09.12.2026 that dropped e2e/Playwright |
| `.gitignore` | "Task copies of the agents (Claude Code worktrees)" → `.claude/worktrees/`; `.e2e-*/`, `test-results/` "left by the E2E tests removed on 09.12.2026" |
| `.gitleaksignore` | Fingerprints for INV-106, INV-189, INV-203, INV-150 on files that no longer exist: `e2e/contract-foundation.test.mjs`, `apps/web/src/shared/api/mocks/{sequences,products}.test.ts`; comments say the lines are needed only "until those branches are merged" |
| `render.yaml` | Render Blueprint for **staging** (ADR-013); "Yoan creates the services…; agents do not deploy and do not use the Render API"; INV-220 |
| `Dockerfile` | ADR-013, INV-84, INV-98 in comments |
| `package.json` script `seed:staging` → `tools/staging/seed.mjs` | Staging seed for INV-80/INV-82: workspace „Тестова кантора“, Фирма А ЕООД, Фирма Б ООД; reads `~/.invoicely/staging-test.env`; cites "Agent notes" and doc "Регресионни сценарии (E2E)" |
| `packages/db/migrations/0001_closed_database.sql:7`, `0014_start_backfill.sql:1` | Staging state on 30.11.2026 and the seed's two companies |
| `apps/api/src/common/config/config.ts`, `apps/api/src/main.ts`, `apps/api/src/modules/files/local-files.controller.ts`, `apps/web/src/config.ts`, `apps/web/src/helpers/auth/supabase-client.ts` | Comments "on staging render.yaml gives it" |
| `scripts/tr-trial/` | INV-78 one-day trial of the Trade Register; README says "M1 върви с VIES" and links `linear.app/invoicely-project/issue/INV-82` |
| `scripts/check-fragment-folders.mjs` | Lint rule "max 8 files per fragment folder" (Yoan, 13.12.2026) — new, but cites CLAUDE.md for the rule, which no longer states it |
| `vitest.config.ts` header | "Yoan, 09.12.2026: the project tests only the sums, VAT, the numbers and the data of an invoice" |
| `fixtures/etalons/README.md` | Folder "locked": change only with Yoan's approval, sums confirmed by Konstantin |
| `packages/shared/src/api/routes.ts` | Route registry grouped by old issues (INV-222, INV-115, INV-160, INV-133, INV-116, INV-135, INV-150, INV-83, INV-92, INV-86, INV-87, INV-132, INV-219, INV-88) |
| `apps/web/src/fragments/company-nav/company-nav-items.ts` | Nav item `documents` disabled (waiting for the old M3) |
| `packages/db/migrations/0005_workspaces_updated_by.sql` | Empty migration file (0 lines) |
| `.claude/` in the repo | Not tracked (only `.claude/worktrees/` in `.gitignore`); no tracked agent config, hooks or agent-runner scripts found |

### 9.3 `docs/sources/` (by design)

`docs/sources/README.md` calls these "raw material from before the Matt Pocock skills setup (13.12.2026) … read-only
input, not the source of truth". All 30 files are from the old process: Discovery 1–5 and „Етапите на v1- M1 до M11.md“
(`discovery/`), ADR-001…013 + reviews + `Речник.md` (`architecture/`), law/Konstantin material (`law/`),
`sketches/flow-sketches.md`. They carry ~470 ADR hits, ~110 M-milestone hits, ~116 `linear.app` links and ~150
Konstantin mentions. They are listed here for completeness; their role is set by that README.

### 9.4 Summary of the leftovers

- 0 references to `agent-runner`; 1 to „Чака Йоан“ (`docs/agents/issue-tracker.md`); 1 to `invoicely-agents`
  (`README.md`).
- About 500 of the ~690 tracked non-generated files carry an old ADR number and/or an old INV issue number in
  comments; ~40 carry an M-milestone.
- ~20 config/doc/script files carry old-process rules (staging ritual, Yoan/Konstantin gates, agents-cannot-touch
  rules, removed e2e, stale gitleaks fingerprints, missing `GLOSSARY.md`/`docs/adr/`).
