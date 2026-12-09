# Invoicely: map, commands, rules

Accounting and invoicing for Bulgarian accountants. pnpm monorepo, strict TypeScript, Node 22, pnpm 10.34.9.

Where a rule below comes from, it names the ADR by its title.

## Where everything is

The sources live outside this public repo, on Yoan's Mac. Grep them, then read the lines you need; never copy them into
the repo.

| What | Where |
| --- | --- |
| The tasks: what to build, the criteria, what is out of scope | Linear, team INV (`get_issue INV-NNN`) |
| Discovery 1–5, „Етапите на v1“, ADR-001…013, the Речник, Konstantin's answers, the E2E scenarios M1–M3 | Linear documents; a copy to grep in `~/projects/invoicely-knowledge/linear/` (refresh it: `node ~/projects/invoicely-agents/factory/factory.mjs knowledge`) |
| The flow sketches: the screens А1–А5 and Д1–Д2, their steps and rules | `~/projects/invoicely-knowledge/prototype/sketches/flow-sketches.md` |
| Every screen and state of the prototype as a picture, the main paths as ordered pictures, what is NOT in v1 | `~/projects/invoicely-knowledge/prototype/screens/INDEX.md`, the PNGs next to it (Read shows a PNG as a picture) |
| The Storybook prototype: tokens, components, shell, screens | `~/projects/invoicely-knowledge/prototype/invoicly-ui/` |
| The clickable prototype and its screen map | `~/projects/invoicely-knowledge/prototype/html/` |
| Where the prototype, the tasks and what is built differ | `~/projects/invoicely-knowledge/reports/` |
| The VAT rules (cells, rates, documents) | `~/projects/invoicely-agents/skills/bg-vat/` |
| What the CI reviewer fails a PR for | `~/projects/invoicely-agents/agents/reviewer.md` |
| The design check of a screen against the prototype | the agent `design-reviewer` in `.claude/agents/` |

## Which source wins

1. What is built and for whom: the task, then Discovery and „Етапите на v1“, then the ADRs. What only the prototype
   shows (INDEX.md, "NOT in v1") is not built.
2. How a screen looks and how the user moves through it: the flow sketches and the prototype's pictures, wherever the
   task is silent. Follow them closely: the same steps in the same order, page or dialog as drawn, one main action per
   screen, the button texts as drawn. `invoicly-ui` is newer than `html`.
3. Accounting and tax: Konstantin's answers in Linear (`Източници`), then the law.
4. Two sources still disagree: take the later document and say in the PR what you chose and from where.

## How we work

There is no runner. Yoan asks in a Claude Code session, and the session does the task itself, from the task to the
merge.

1. Read the task in Linear and the sources it needs. A criterion that contradicts a source, or something the user will
   see with no criterion: stop and tell Yoan, with the fix you propose. A small gap a source settles: settle it and
   write it in the PR.
2. A screen: find it and its path in `INDEX.md` and `flow-sketches.md` and read the pictures before writing code.
3. Work in a git worktree on a branch from `origin/main`. Tests first, one per criterion with its number in the name
   (К1, К2, ...), written from the task and the law, not from the code; commit them; then the code until they pass.
4. Before every push: `pnpm typecheck`, `pnpm lint`, the unit tests (`pnpm test:unit`), the build and the tests
   the task touches. Docker is started only for those. A test of `e2e/*.test.mjs` that starts a database
   (`node --test e2e/<file>.test.mjs`): when the task changes the database, a migration, the start of the api, a
   handler of a queue or `common/jobs`, or `tools/e2e/`. A scenario (`pnpm e2e e2e/scenarios/<file>.spec.ts`; the
   arguments go on to `playwright test`): when the task changes a screen or a route that scenario uses. The whole
   `pnpm test` is not run in a session: CI runs it on every PR.
   A screen: run the `design-reviewer` agent and fix its critical and nit-now findings. Then go through the diff along
   the six dimensions of `reviewer.md` (correctness, security, scope, code-quality, test-quality, design) and fix what
   the CI reviewer would flag. The aim is a review that passes on the first push.
5. PR in Bulgarian, title „INV-NNN: <the task's title>“. The description starts with the task from Linear as it is
   (what, the criteria, out of scope): the CI reviewer sees only the PR, not Linear. Then: what the user sees on
   staging after the merge, criterion by criterion the test that covers it, the decisions with their source. A screen:
   the line "Дизайн: сверено с прототипа (<its Screens>), оценка <its Score>" from the design-reviewer, or the heading
   "Дизайн: отворени бележки" with the findings left open; without one of them the CI reviewer flags the screen as
   not compared.
6. CI and the review job: read the review
   (`gh api repos/invoicely-organization/invoicely/pulls/N/reviews --paginate`) and the inline comments
   (`.../pulls/N/comments`). The review is FAIL only for a critical finding (the list in "How to write code here").
   Fix every critical finding in the same PR. A finding that is wrong gets a one-line reply in its thread with the
   source; the reviewer reads the threads on the next round. The small findings (nit-now, nit) do not send the PR
   back: when a push is needed anyway, fix them in it; when the review is PASS, do not push for them alone (a push is a
   whole run of CI): write them into the task of the flow in Linear under "Дребни бележки от ревюто" and fix them all
   in one PR at the end of the flow. From the second round on the reviewer adds no new small findings.
7. Green CI and review PASS: squash-merge with `--match-head-commit` at once, then watch main's CI; main deploys to
   staging. Right after the push make sure the session is woken when CI ends (Auto-fix for the PR, or one background
   command that waits for the checks) and merge then; a green PR does not wait for other work.
8. At the end of a feature, update the E2E scenarios in Linear in one pass.

Cost: a small edit is done in the session, never by a separate agent; one session builds one task, from the task to
the merge, and at most 3 sessions build at once on this Mac.
Messages to Yoan: Bulgarian, short and precise, no em dashes and no arrows, straight quotes (").

## How to write code here

Read this before the first line of code. The CI reviewer stops a PR (critical) for each point marked ✋; the rest are
the habits that keep a review to one round.

**Before you write**

- ✋ Look for what already exists. Before a new helper, component, hook, schema, query or test helper, grep its job
  (`rg "formatMoney|IBAN|uuidV7"`), and use what is there. The same block twice in the diff is the same finding: move
  it to one place first. Where shared things live: for the web `components/` (parts without data), `helpers/`
  (functions), `services/` (requests), `i18n/bg.json` (texts); for the api `common/` (infrastructure) and the owner
  module's `<module>.queries.ts`; for both `packages/shared` (schemas, enums, error codes, rules the api and the web
  share) and `packages/domain` (business rules); for tests `e2e/support/`.
- ✋ Put the code where the map says. Business rules and every sum on money in `packages/domain`; the api only
  validates, calls `domain` and `db` and maps the result; the web only shows. SQL and `drizzle-orm` only in
  `*.repository.ts`, `*.queries.ts` and `common/db`. A module reads another module's data through its
  `<module>.queries.ts` and writes through its service. A backend task does not change `apps/web`, a frontend task
  does not change `apps/api`, `packages/db` or `packages/domain`.
- ✋ Build what the task says, all of it and nothing more: every criterion (К1, К2, ...), nothing from "Извън
  обхвата", no feature nobody asked for.

**While you write**

- ✋ Every criterion has a test with its number in the name, written from the task and the law, not from the code. A
  test must be able to fail: no test that repeats the code's own computation, no weakened or deleted test, no changed
  etalon, no test that waits a fixed time or depends on another test's data.
- ✋ Security: every route is behind the login (`@Public()` only where the task says so) and every route of a company
  behind `CompanyAccessGuard`; a new table has RLS, grants, the audit trigger and a line in `owners.ts`; a check done
  in the browser is done on the server too; no secret in the code; input is validated with the zod schema of the
  contract.
- ✋ Good practice the reviewer names: no swallowed error (`catch {}` without a reason), no dead or commented-out
  code, no magic value where the theme has a token or the code a constant, no `any`, cast or `!` that hides a type
  error, one function does one thing, and a screen handles its four states (first load, empty, error, data).
- A screen uses only the shared parts and the theme's tokens: no arbitrary Tailwind value, no inline style, no literal
  colour, no Bulgarian text outside `i18n/bg.json`, one main (orange) action per screen. A part two fragments need
  moves to `components/` or `helpers/`.
- Names: the words of the Речник; one name for one thing (the table of the modules). A comment says why, never what
  the next line does.
- A route, a schema or an error code changes in `packages/shared` first (`pnpm contract:build`), then the api and the
  web follow it; the web never writes a type or a request by hand.

**Before you push**

- Read your own diff as the reviewer does, point by point of this section. A finding you can predict costs a push
  and a whole run of CI when the reviewer makes it.
- The map in this file and the comment at the top of a module's `index.ts` change in the same PR as the code.

## Map

- `apps/web`: React SPA built with Vite. Screens only; no business rules, no money math. (ADR-001 Frontend архитектура)
  - The folders of `apps/web/src` (INV-220; ADR-001 §2): `app/` (the entry, the router, `routes/`), `i18n/` (`bg.json`,
    `t.ts`), `services/` (the requests, one file per area; the generated client in `services/generated/`), `screens/`
    (the screens of the menu), `fragments/<theme>/` (parts with behaviour: sections, modals, forms), `components/` (the
    shared parts without data) and `helpers/` (shared functions: money, dates, IBAN, `auth/`, `api-error.ts`,
    `use-company-id.ts`). A screen uses fragments; both use services, components, helpers and i18n; services use only
    helpers; components and helpers use nothing above them (`.dependency-cruiser.mjs`, the rules `web-*`). No folder has
    an `index.ts`: a file is imported by its own path (ESLint `invoicely/no-folder-index`).
  - Texts: every Bulgarian text is a flat key of `i18n/bg.json` (`"area.name"`, a place as `{name}`, a count as
    `{ "one": ..., "other": ... }` with `{n}`), read by `t(key, params)`, typed by the keys. Bulgarian text in JSX or in
    `aria-label`, `title`, `placeholder`, `alt` fails the lint (`invoicely/no-bulgarian-text`); a key nobody uses fails
    `i18n/t.test.ts`.
  - Data (ADR-001 §4, §13; `services/query-client.ts`): fresh 1 minute (`FRESH_MS`), kept 30 minutes (`KEEP_MS`), the
    chart and the reference lists fresh 1 hour (`REFERENCE_FRESH_MS`), `/me` and the workspace read once (`READ_ONCE`).
    A link pointed at brings the file of its screen and its data: the router has `defaultPreload: 'intent'` and the
    route's `loader` calls the `prefetch*` of the services; a service only the screen of the route uses is asked with it
    (`prefetchWith` of `app/routes/prefetch-with.ts`), so it stays out of the first load. A skeleton shows only after 200 ms (`useSlow` of
    `components/use-slow.ts`); a section with a title is `Section` of `components/section.tsx` (loading, empty, error,
    data).
  - Size (ADR-001 §15; `e2e/web-structure.test.mjs` builds with the settings of staging and fails over the limits): of
    Supabase only the login (`@supabase/auth-js`, `helpers/auth/supabase-client.ts`); every screen is a file of its own
    (`lazyRouteComponent`), the dashboard too; a modal with a form is asked at its opening
    (`lazyModal` of `components/lazy-modal.tsx`, as `fragments/bank-accounts/lazy-bank-account-modal.tsx`), so are the panel of the menu of a firm
    (`fragments/company-nav/company-nav-panel.tsx`) and the notifications (`toast` of `components/toast.ts`, never
    `sonner` itself). A file of the first load takes a constant of the contract from `services/generated/model`, not
    from `@invoicely/shared`, whose schemas bring zod. `fetch` is allowed only in `services` and `helpers/auth`; Radix
    only in `components`; no redux, zustand, jotai or mobx (ESLint).
- `apps/api`: NestJS. Thin handlers: validate, call `packages/domain` and `packages/db`, map the result.
  (ADR-002 Backend и API)
  - `apps/api/src/modules/<module>/`: one folder per module of ADR-011 that has code; another module imports it only
    through its `index.ts`, which starts with a comment of what the module owns. A module without code yet has no
    folder (INV-221): the task that brings its first route, queue or query makes it; its level is already in
    `.dependency-cruiser.mjs`.
  - `apps/api/src/common/`: infrastructure (`auth`, `db`, `jobs`, `idempotency`, `mail`, `registry`, `health`, ...). It
    never imports a module. `common/auth` checks the Supabase JWT (JWKS of `SUPABASE_URL`) on every route; a route
    without login is marked `@Public()`; the first request of a new session writes the login into the audit through
    `common/db`. `common/config` checks the env with zod at start (`MIGRATIONS_DATABASE_URL`, `DATABASE_URL`; optional
    `RENDER_GIT_COMMIT`, which `GET /health` shows as `commit`, else `"unknown"`; `DATABASE_POOL_MIN`, default 1, the
    connections the pool of the api keeps open, INV-221; the settings of the files, INV-125: `FILES_DRIVER`,
    `supabase` without it or `local` with `FILES_LOCAL_DIR`, and the optional `SUPABASE_URL` and `SUPABASE_SECRET_KEY`).
    `common/db` runs the migrations at start as `app_owner` (a failed one stops the api) and holds the client as
    `app_api`; `GET /health/ready` is 200 while the database answers, else 503. `Database.withWorkspaceTx` is the
    transaction on the level of a workspace (`WorkspaceTx`, with `app.user_id` and `app.workspace_id`); `uuidV7` makes
    the ids; `isUniqueViolation` names the constraint a unique violation of Postgres met;
    `withCompanyTx` (`CompanyTx`, with `app.company_id` and, for the audit, the company's `app.workspace_id`)
    is the transaction of one company and `withWorkspaceReadTx` (`WorkspaceReadTx`, read only) the read of the
    dashboard. The access to a company is read in the transaction of the work (INV-221): `CompanyAccessGuard` only
    says which access the request asks for (`demandCompanyAccess`; a companyId that is not a UUID is 403 there), the
    first transaction of the request reads the role with its settings (`COMPANY_ROLE_SQL`, the one query for the
    role) and answers 403 (`noCompanyAccess`) before any work; `CompanyAccessInterceptor` reads it for a request
    refused before a transaction (a wrong body, no Idempotency-Key) and fails a route that answers without one. `common/idempotency`
    (`requireIdempotencyKey`, `withIdempotency`, and `storedAnswer` for an action whose work is outside the transaction;
    table `idempotency_keys`) and `common/registry` (`ViesClient`: `lookupBg(eik)` and, INV-143, `lookup(vatNumber)` for
    any member state; `VIES_URL`, 5 s timeout; the log has no number or name). `modules/counterparties` (INV-143, L1):
    the five routes of the registry under `/companies/{companyId}/counterparties` (the list by name with the collation
    `app.bg` of migration 0024, Cyrillic then Latin, 100 a page, the cursor is the id of the last one; `q` through
    `searchTermsOf` in the name, the name in Latin letters (`app.latin_lower` of migration 0040, INV-227), `name_latin`,
    the ЕИК and the VAT number; one ЕИК and one VAT number once in a company, 409 `COUNTERPARTY_EXISTS`; a PATCH is
    checked on the record after the change; `ibans` is the whole list), `vies-check` (VIES outside the transaction,
    503 `VIES_UNAVAILABLE` keeps nothing, the answer is a row of `vies_checks`, which app_api may only add), and
    `counterpartiesQueries.getForSnapshot`, `exists`. `modules/documents` (INV-156, L1): the five routes of the
    products of a company under `/companies/{companyId}/products` (the contract of INV-150, `products.ts`; the list by
    code, the numbers by size and then the other codes with the collation `app.bg`, 100 a page, the cursor is the id of
    the last one; `q` through `searchTermsOf` in the code, the name and the name in Latin letters; one code once in a
    company, 409 `PRODUCT_CODE_EXISTS`; a PATCH is checked on the product after the change, a service always has `cn8_code` `00000000`; `next-code` is the largest
    number among the codes plus 1; the price is `numeric(18,4)` and text in the api, never a float; no DELETE, a
    product is stopped with `isActive`), and `documentsQueries.getProduct`, `listProductsByIds`, and, INV-119,
    `getDocumentKind(tx, code, date)` (the kind of a document in the version of that date, with its code in the VAT
    journals, from the reference table `document_kinds`).
    `modules/invoicing` (INV-162, L1; ADR-009): the routes
    `listSequences` and `setSequenceStartNumber` under `/companies/{companyId}/sequences` (the three sequences of
    `SEQUENCE_KINDS`; a sequence has a row in `number_sequences` only once its start number is set or it knows a
    number, and without a row it is answered as not set, version 1; the start number is set once, 409
    `START_NUMBER_ALREADY_SET`, and above every number of the sequence in `issued_numbers`, 422
    `START_NUMBER_TOO_LOW`; the audit event `number_sequence.start_number_set`; INV-226: `lastIssueDate`, the date of
    issue of the document of the last number, read through `documentsQueries.getIssueDate`), `InvoicingService.takeNumber(tx,
    kind)` for the issuing (the next number as 10 digits by `UPDATE ... RETURNING` in the transaction of the caller;
    422 `START_NUMBER_REQUIRED` without a start number), `InvoicingService.takeIssueNumber(tx, kind, requested)` for an
    invoice (INV-226; ADR-009 §4 since 09.12.2026: the number written in it only forward, `UPDATE ... SET last_number =
    n WHERE last_number < n`, else 422 `NUMBER_NOT_AFTER_LAST`; a jump forward is taken; without one the next number;
    the first invoice starts the sequence with its number or the suggestion), and `invoicingQueries.getSequence`,
    `readSequence`, `lastIssued`. A row of
    `issued_numbers` is never deleted: app_api has no DELETE and the trigger `no_delete` of migration 0029 refuses
    every role. The issued invoices (INV-219, `IssuedInvoicesService` of `modules/invoicing`; the contract is
    `issued-invoices.ts`): the routes `listIssuedInvoices` (the drafts first, then by number, the largest first, 100 a
    page, with `totals` of the issued ones), `createIssuedInvoice` and `updateIssuedInvoice` (a draft, saved as it is,
    the whole of it at every save), `previewIssuedInvoice` (the sums, nothing written), `getIssuedInvoice`,
    `issueInvoice` and `getIssuedInvoicePdf` under `/companies/{companyId}/issued-invoices`. A draft keeps the number
    written in „Фактура №“ as `requestedNumber` (10 digits, `documents.requested_number` of migration 0039). „Издай“ is one
    transaction under the lock of the sequence: the draft by `issuableInvoiceSchema` (400), the date not in the future
    (400 `DATE_IN_FUTURE`), the data of the company and of the counterparty (422 `ISSUER_DATA_MISSING`,
    `COUNTERPARTY_DATA_MISSING`), the date not before the one of the last number (422
    `INVOICE_DATE_OUT_OF_ORDER`), then its number (`takeIssueNumber`) with its row in `issued_numbers`, the snapshots of the two sides
    and the job `invoicing.pdf` (`Jobs.enqueueDocumentPdf`); an issued invoice answers 409 `ALREADY_ISSUED` to a change
    or a second „Издай“. The sums are `invoiceTotals` of `@invoicely/domain/vat`. The handler of the queue
    (`invoicing.jobs.ts`) draws the PDF (`invoice-pdf.ts`: pdfkit and the font of `apps/api/assets/fonts`), keeps it
    with `FilesService.storeForJob` and writes it on the document. The rows are `documents` and `document_lines` of
    `modules/documents`: `IssuedDocumentsService` writes them in the transaction of invoicing,
    `documentsQueries.getIssuedDocument`, `listIssuedDocuments`, `issuedDocumentsTotals`, `getIssueDate` read them, and
    the triggers of migration 0038 keep an issued document and its lines from every change but its status, what is
    settled, its accounting month and its PDF, once. `companiesQueries.issuer` and `bankAccount` give the company and
    its bank account for a document. `modules/files` (INV-125, L0; ADR-003 §6): `FilesService.store(tx, { bytes, mime, originalName })`
    keeps a file of the company of the transaction (the bytes in the storage under `{companyId}/{sha256}` first, then
    the row of `files` in the transaction of the caller; the same bytes again give the first record),
    `filesQueries.get` gives the record, and the route `getFileDownloadUrl` a signed address valid for 5 minutes. The
    storage (`FileStorage`, picked by `FILES_DRIVER`): the private bucket `company-files` of Supabase Storage through
    `@supabase/storage-js`, made at start when missing (without `SUPABASE_SECRET_KEY` the api starts and the files
    answer 503 `STORAGE_NOT_CONFIGURED`; Storage that refuses does not stop the start), or with `local` a folder on the
    disk, whose signed address is the route `/api/v1/local-files/...` that exists only then (the E2E stack). app_api
    may only read and add `files`; the log never has a name, a path or an address of a file. `FilesModule` is global.
    `modules/companies` (INV-82): `POST /workspaces/{workspaceId}/companies`, `GET, PATCH
    /companies/{companyId}` (behind `CompanyAccessGuard` of `modules/workspaces`, which reads `company_access`),
    `GET /registry/eik/{eik}` (in the registry of `packages/shared` since INV-132, `registry.ts`, unchanged); the
    creation of a company makes in its transaction the chart of accounts (`modules/chart`, from `chart_templates`), the
    months and the fiscal year (`modules/periods`, `createForCompany`), and a new start date makes the months and the
    year again while the company has no records, else 422 `START_DATE_LOCKED` (INV-83);
    `GET /companies/{companyId}/periods` and `GET /companies/{companyId}/chart-accounts` read them (registry routes; no
    route writes the chart). The VAT treatments of the sales (INV-119, `modules/chart`, the reference table
    `vat_treatments` with the rate, the ground and the cells of the VAT return): the registry route `listVatTreatments`,
    `GET /companies/{companyId}/vat-treatments?documentKind=&date=` (what a document of this kind may carry on this
    date: the rule `salesTreatmentCodes` of `@invoicely/domain/vat`, the version in force on the date; a company not
    registered for VAT that day gets only `sale_not_registered` for an invoice and a note and nothing for a protocol
    and a report), and `chartQueries.getVatTreatment`, `listSalesTreatments`; chart may not import companies, so
    `CompaniesModule` gives it the reader of the VAT registration at start (`ChartService.useCompanyVatRegistration`,
    `companiesQueries.vatRegistration`). The bank accounts of a company (INV-92, `bank_accounts` of `modules/companies`,
    `BankAccountsService`): the registry routes `listBankAccounts`, `createBankAccount` (Idempotency-Key),
    `updateBankAccount` (the bank and `isDefault`; another IBAN or currency is 422 `BANK_ACCOUNT_FIELD_LOCKED`) and
    `removeBankAccount` under `/companies/{companyId}/bank-accounts`; each account and its sub-account of 503 (EUR) or
    504 (`ChartService.createSubaccount`, `renameSubaccount`, `removeSubaccount`) are one transaction, and exactly one
    account is the default; the IBAN rules and the BNB codes of the banks are in `packages/shared` (`iban.ts`). The move
    of a company into another workspace (INV-87, `company_transfers`, registry routes of `packages/shared`
    `transfers.ts`): `POST, GET /companies/{companyId}/transfers`, `POST .../transfers/{transferId}/cancel`, `GET
    /workspaces/{workspaceId}/transfers` (the requests into it), `POST
    /workspaces/{workspaceId}/transfers/{transferId}/accept` and `.../decline`; the accept moves the company in one
    transaction (the accesses through `WorkspacesService`, 409 while `operations` has one queued or running other than
    the refresh `tasks.refresh`, 409 for an ЕИК already in the workspace); migration 0020 holds its policies, the trigger that lets `companies.workspace_id`
    change only by an accepted request, and the reads across the two workspaces (`app.company_transfer_views`,
    `app.open_workspace_ids_of_email`); every action is an audit event `company_transfer.*`; `modules/dashboard` (INV-88):
    `getDashboard`, `GET /workspaces/{workspaceId}/dashboard?q=&state=&cursor=` (the counts, „Днес“, the deadlines and
    reminders of the next 30 days, and the companies with name, ЕИК, role, state and next action, pages of 100), from
    `tasksQueries` only (migration 0026: `company_states` and `deadlines` read through `withWorkspaceReadTx`).
    `modules/workspaces`: `GET /me` (the first request after the registration creates the user, his workspace
    and the owner membership in one transaction; a user left with no workspace and no access gets a new one),
    `GET, PATCH /workspaces/{workspaceId}`, and the team (INV-85): `GET /workspaces/{workspaceId}/members`,
    `DELETE .../members/{userId}`, `GET, POST /workspaces/{workspaceId}/invitations`, `DELETE .../invitations/{id}`,
    `POST /invitations/{token}/accept` (only the hash of the token is kept; the link is `WEB_ORIGIN/invitations/<token>`,
    `WEB_ORIGIN` of `common/config`); they are in the registry of `packages/shared` since INV-222 (`workspaces.ts`,
    `team.ts`), as the routes of a company (`companies.ts`) and of its findings (`findings.ts`). `modules/checks` (INV-84): `GET
    /companies/{companyId}/findings` (the open findings) and `POST .../findings/{findingId}/dismiss` (with a reason and
    `version`), and the handlers of `checks.run` (the checks of `@invoicely/domain/checks`, reconciled with the stored
    findings by the four rules of ADR-010 in `findings-reconcile.ts`; a run, a dismissal and `job.failed` hand the open
    findings to `tasks`, and a run ends with the refresh of the company) and `checks.dead-letter` (the finding `job.failed`
    and the error line in the log); `modules/tasks` (INV-86): the legal deadlines of a company (`deadlines`, ДДС and обр. 1
    и обр. 6 from the start month to 3 months ahead, by `companyDeadlines` of `@invoicely/domain/calendar`), one task per
    open deadline and per open finding (`tasks`, ADR-010), `company_states` (`refreshed_at`; INV-88: the state for the
    dashboard, written at the end of every refresh and of every `applyFindings`), the handlers of `tasks.refresh`
    and `tasks.nightly`, and `GET /companies/{companyId}/deadlines` (with the reminders), `/tasks`, `/state` and `POST
    .../refresh` („Провери сега“, 202 with the jobId); `modules/audit`: the handler of `audit.partitions` (the monthly parts of `audit_log` 3 months ahead; a row whose
    month has no part goes into the spare part `audit_log_default`, and the handler moves it to the part of its month,
    migration 0027). `common/jobs` is pg-boss in the
    process of the api (schema `pgboss`, through `DATABASE_URL`, the session pooler): `JOBS_ENABLED` of `common/config`
    (default `true`; `false` sends jobs but takes none) says whether this process takes them, `CHECKS_DEBOUNCE_SECONDS`
    (default 30; only the test runs shorten it) when `checks.run` starts after a change, `JOBS_POLLING_SECONDS` (default
    2, the pg-boss default; the E2E stack gives 0.5) how often a worker asks for jobs; a worker takes up to 10 jobs
    of its queue at a time (`JOBS_BATCH_SIZE`), each with its own outcome, and asks again at once after a full batch;
    the queues and their settings are in `queues.ts`; a module gives its handlers with `Jobs.register`; `main.ts` calls `Jobs.start` before
    the api listens and `Jobs.stop` on SIGTERM; the start sends no job (INV-221): `DailyWork` starts the work of the
    day at the first `GET /me` of the day, without delaying the answer: `Jobs.sendDaily` (one `jobs.cleanup` and one
    `audit.partitions` a day for the whole server) and, for each workspace of the user, what a module gave with
    `DailyWork.registerWorkspaceWork` (`tasks`: one `tasks.refresh` and the checks for every company not refreshed
    that day); the schedules by the clock stay for a process that does not sleep; `Jobs.enqueueChecks(tx, period, reason)` is the only sender of
    `checks.run`, in the transaction of the change; `Jobs.enqueueCompanyRefresh(tx, requestedBy)` the only sender of
    `tasks.refresh` (the creation of a company, „Провери сега“, the first login of the day, the night), with its row in `operations` (the jobId; one
    queued or running per company); `common/jobs` marks the operation running, succeeded or, after the last attempt,
    failed, and answers `GET /companies/{companyId}/jobs/{jobId}`; with `INVOICELY_TEST_STACK=true` `POST
    /api/v1/test/jobs/tasks.nightly` sends the night now. A job works in `Database.withSystemCompanyTx` (one company, no
    user) or `withSystemTx`. `common/clock` is the one source of
    "now"; with `INVOICELY_TEST_STACK=true` (the E2E stack only) it starts at 30.11.2026, 10:00 Sofia time and the
    test-only routes `/api/v1/test/clock` set and move it; without the setting they do not exist (404).
- `packages/domain`: business rules (money, calendar, VAT, posting, bank, checks). Pure, no I/O. Each area is imported
  as `@invoicely/domain/<area>`; `calendar` gives the legal deadline (`dueDate(rule, 'YYYY-MM', holidays)`), the months
  and the first fiscal year of a company (`companyPeriods`, `firstFiscalYear`) and the day in Bulgaria (`sofiaDate`),
  and the deadlines and reminders of one company (`companyDeadlines`, `companyReminders`, `daysUntil`; INV-86);
  `checks` holds the checks as pure functions that return findings (`companyMissingInvoiceData`, ЗДДС чл. 114); `tasks`
  the priority and the order of the tasks (ADR-010), and the state of a company for the dashboard and the order of
  „Днес“ (`companySummary`, `compareDashboardCompanies`; INV-88); `calendar.deadlineMove` says why a deadline moved.
  The rules of a start date (`checkStartDate`, `companyStartSchema`) are in `packages/shared`, for the api and the web;
  so are the check of the ЕИК and the Bulgarian VAT number (`eik.ts`, `isValidEik`, `vatNumberOf`; `domain/vat` gives
  them on, INV-132). `vat` also holds the rule of the sales (INV-119): which VAT treatments a kind of document may carry
  (`SALES_TREATMENT_CODES`, `salesTreatmentCodes(documentKind, vatRegistered)`) and whether a company is registered for
  VAT on a date (`isVatRegisteredOn`), and, INV-219, the rules of an issued invoice (`invoiceTotals`, `lateInvoiceDays`
  with the 5 days of ЗДДС чл. 113, ал. 4, `invoiceVatPeriod`, `invoiceAccountingPeriod`, `missingRecipientInvoiceData`). `money` (INV-219) is the
  arithmetic on sums without a float: `lineNetCents` (quantity times price, decimals as text, to the cent with the half
  away from zero), `vatCentsOf`, `sumCents`, and `formatCents` and `formatRateBp` for a printed document.
- `packages/db`: Drizzle schema and data access for Supabase Postgres; `packages/db/owners.ts` names the owner of every
  table. Tables per module (`@invoicely/db/workspaces`, `@invoicely/db/audit`, `@invoicely/db/files`,
  `@invoicely/db/tasks`,
  `@invoicely/db/counterparties` (its foreign keys between its tables are by `(company_id, id)`, ADR-003 §1),
  `@invoicely/db/documents` (`products`, INV-156; `document_kinds`, INV-119; `documents` and `document_lines`,
  INV-219),
  `@invoicely/db/invoicing` (`number_sequences`, `issued_numbers`; a number is a `bigint`), and
  `@invoicely/db/jobs` for `operations` of `common/jobs`); SQL migrations in `migrations/`
  (drizzle-kit `generate`, hand-written ones with `--custom`: roles, RLS, triggers, the audit log); the role check is
  `pnpm --filter @invoicely/db run check:roles`. Every table in schema `app`: ENABLE and FORCE RLS, policies "no
  setting, no rows", explicit grants, the audit trigger `app.audit_row`, a line in `owners.ts`. (ADR-003 Модел на
  данните)
  - Reference tables (ADR-006 Справочни данни с дати; today `deadline_rules`, `holidays` in `@invoicely/db/periods`,
    `chart_templates` in `@invoicely/db/chart`, whose rows are `reference/chart_templates.csv`, INV-77 and INV-79, and,
    INV-119, `vat_treatments` in `@invoicely/db/chart` and `document_kinds` in `@invoicely/db/documents`):
    the common columns from `referenceColumns()`, a line in `src/reference-tables.ts`, and in the migration
    `CALL app.make_reference_table('<table>')` (the trigger that allows only `valid_to` and `superseded_by_id` once
    from empty, the EXCLUDE on btree_gist, SELECT only for `app_api` and `app_worker`, a read-only policy, the audit
    trigger). The rows with fixed ids are in `packages/db/reference/<table>.json` and come in by numbered seed
    migrations, never by UPDATE of a value or DELETE. Checks: `check:reference` (the tables against the files, on a
    migrated database) and `check:reference-migrations` (static, in `pnpm test`).
- `packages/shared`: the contract shared by web and api: zod schemas, enums, error codes. The route registry is in
  `src/api/` (`routes.ts`); `pnpm contract:build` writes `openapi.json` and the Orval client
  `apps/web/src/services/generated/`, `pnpm contract:check` (in `pnpm test`) fails when they are stale. Changed only
  in "Договор" tasks (README, "Договор"). The counterparties (INV-132, `counterparties.ts`): the schemas, the rules the
  api and the mock share (`counterpartyAfterChanges` for a PATCH, `counterpartyIdTypeOf`, `counterpartyTypeOf`,
  `counterpartyMatches`), the countries of the EU (`countries.ts`). The search of a list (INV-227, `transliteration.ts`):
  `searchTermsOf(q)` (the text in small letters and its transliteration) and `latinLowerOf` (a name in small Latin
  letters, the same as the SQL function `app.latin_lower` of migration 0040) and `matchesSearch(values, q)` (one of the
  values contains a term); `counterpartyMatches` and `productMatches` (`products.ts`) use it and are the rule of the
  api for the mocks.
  The numbers of a sequence (`sequences.ts`): `sequenceNumberOf` (a written number as 10 digits) and, INV-226,
  `skippedNumbers` (the numbers a number written in an invoice skips, for the warning of the form).
- `apps/api/src/common/errors` (`AppError`, `ApiExceptionFilter`), `common/validation` (`ZodValidationPipe`, a thin pipe
  over the zod schema; its 400 is `validationFailedOf`, whose `details.fields` are `fieldErrorsOf` of the contract, as
  the mocks of the web answer: the code of the check, REQUIRED for a missing required field, else the code of zod; a
  service that checks a value itself uses it too; `afterIdOfCursor` reads the cursor of a list, the id of the last
  record of the page before), `common/contract` (`expectMatchesContract`, and `unregisteredRoutes`:
  every route under `/api/v1` is in the registry, with no list of exceptions, INV-222).
- `apps/web/src/services`: `apiFetch` (the Orval mutator), `useIntent`, the query client,
  `useKeepApiAwake` (INV-221: the frame after login asks `GET /health` every 10 minutes while the tab is visible, so the
  api does not fall asleep; `apps/web/index.html` asks it once at once, before the app loads); `mocks/` holds
  the MSW handlers (`pnpm dev:mock`, `mocks/enabled.ts`).
- `apps/web/src/screens/app-layout`: the frame after login: the logo (a link to `/`), the switcher of the firm
  (`fragments/company-switch`, INV-90: the pill of the firm of the address, its menu with the search through the
  dashboard, „Всички фирми“ and the last opened firms, kept in the browser per user), on a screen of a firm its menu
  (`CompanyNav` of `fragments/company-nav`, INV-109) and the avatar, whose menu holds the name, the email, „Кантора: {име}“
  and „Изход“; one row over 980px, rows below (the `wide:` breakpoint of the theme), only „Меню“ under 768px. An
  address with an anchor shows its element once the screen draws it (`use-scroll-to-anchor.ts`).
  The firm of the address is `useCompanyId()` of `helpers/use-company-id.ts`. A form with changes not saved asks before its page
  is left: `UnsavedChangesGuard` of `components` (the card of a firm uses it).
- The menu of a firm (INV-109): every point and row is in `fragments/company-nav/company-nav-items.ts` (label, address,
  place `bar`, `more` or `phone`, sentence, `enabled`, `phone`); the task that connects a section turns its row on.
  „Още“ and „Меню“ are panels from the right (`components/sheet`). A firm opens on „Задачи“ (`companyHomePath`).
- The counterparties of a firm (INV-223, against the api of INV-143; the row „Контрагенти“ of „Още“): three pages,
  `screens/counterparties` (the list at `/c/$companyId/counterparties`, the search in the address as `?q=`),
  `screens/counterparty-new` (`.../new`) and `screens/counterparty-card` (`.../$counterpartyId`), routes in
  `app/routes/counterparties.tsx`, requests and cache keys in `services/counterparties.ts`. Their parts are in
  `fragments/counterparties`: the two forms share the state (`use-counterparty-form.ts`), the fields
  (`counterparty-fields.tsx`, `counterparty-ibans.tsx`, the collapsed line `counterparty-details-summary.tsx`) and
  `counterparty-values.ts`, which asks the rules of the contract (`createCounterpartySchema`) and makes the body of the
  POST and the changed fields of the PATCH; `use-eik-lookup.ts` is the lookup by ЕИК, `counterparty-vies-check.tsx` the
  check in VIES of the card. A new counterparty, on its page and in the block of a document, is
  `use-counterparty-create.ts` (the ЕИК in VIES, the name and VAT number from it, the write and its 409
  `COUNTERPARTY_EXISTS`) with the chips of its type (`counterparty-type-chips.tsx`). `CounterpartyPicker` (`counterparty-picker.tsx`) is the choice of a counterparty for the
  forms of the documents („Нова фактура“): a click drops the saved ones under „+ Добави нов контрагент“ (INV-227), which
  opens, INV-226, the block „Нов контрагент“ in place of the field (`counterparty-new-block.tsx`, its state
  `use-new-counterparty.ts`: from an empty field the type and the ЕИК alone, the ЕИК in VIES, the write when the
  document is issued or saved). The address VIES gives is split into its fields by `vies-address.ts` (the real shape
  `<address> обл.<ОБЛ>, гр.<ГРАД> <код>`, INV-227), on the page and in the block. The names of the countries are in
  `helpers/countries.ts`.
- The products and services of a firm (INV-224, against the api of INV-156; the row „Продукти и услуги“ of „Още“): one
  page, `screens/products` (the list at `/c/$companyId/products`, the search in the address as `?q=`), route in
  `app/routes/products.tsx`, requests and cache keys in `services/products.ts` (`refreshProducts` after a write). A product has no page: `fragments/products` holds the dialog „Нов продукт или услуга“
  (`lazy-product-modal.tsx`, `product-modal.tsx`, `product-form.tsx`; it also changes a product), `product-values.ts`
  (the body of the POST, the changed fields of the PATCH), `unit-select.tsx`, „Спри“ and „Пусни“
  (`use-product-active.ts`), `productConflictOf` for a 409 (`product-conflict.ts`), and `ProductPicker` (`product-picker.tsx`), what a line
  of a document sells (INV-226): free text, with the active products that match offered as „name · unit · price“ under
  „+ Нов …“; the free-text mode of `Combobox` of `components`. `Combobox` with `listOnClick` drops its list at a click
  and with `addRow` has a row „+ …“ first (INV-227; only the two pickers, not „Държава“). The short name of a unit is `unitShortName` of `helpers/units.ts`.
- The sales of a firm (INV-219, against the api of the issued invoices; the point „Продажби“ of the bar): four pages,
  `screens/sales` (the list at `/c/$companyId/sales`, the filters in the address as `?status=&from=&to=&q=`, the row
  „Общо“ from `totals` of the server), `screens/invoice-new` (`.../sales/invoices/new`), `screens/invoice-edit` (a
  draft, `.../sales/invoices/$invoiceId/edit`) and `screens/invoice` (an issued invoice, `.../sales/invoices/$invoiceId`;
  a draft and an issued invoice opened by the other's address lead to their own), routes in `app/routes/sales.tsx`,
  requests and cache keys in `services/issued-invoices.ts` (`keepIssuedInvoice` after a write, `useInvoiceSums` for the
  sums of a draft from `previewIssuedInvoice`, `useIssuedInvoicePdf`, asked again while the PDF is made) and
  `services/vat-treatments.ts`. Their parts are in `fragments/invoices`: `invoice-form.tsx` („Запази чернова“, and
  „Издай“: the check, the question in place of the buttons (`invoice-question.tsx`, no window, INV-226) with the number
  and the sum, then the new counterparty, the new products of the lines (`line-products.ts`), the save and the issuing
  with one Idempotency-Key per intent, what the server refused with the link to where it is fixed), its state
  (`use-invoice-form.ts`, the errors by the path of the contract) and `invoice-values.ts` (the body of a draft; the
  checks are `saveIssuedInvoiceSchema` and `issuableInvoiceSchema` of the contract; the form opens with one empty line,
  and a line not touched is left out at a save and at „Издай“, INV-227), „Фактура №“
  (`invoice-number-field.tsx`; what the written number will be, is refused or skips, `invoice-number.ts`), the VAT of
  the lines by the client (`invoice-party-vat.ts`), the collapsed „Дати, валута, сметка“ (`invoice-details.tsx`), the
  lines (`invoice-lines.tsx`), „Общо“ (`invoice-totals.tsx`), what both forms load first (`use-invoice-form-data.ts`,
  the sequence read anew before the form opens), and for
  an issued invoice `invoice-document.tsx` and „Свали PDF“ (`invoice-pdf-button.tsx`). The browser multiplies no sum:
  every one is the server's. `Textarea` of `components` is the field of several lines; `useDebounced` of
  `helpers/use-debounced.ts` a value after the typing pauses; `useProductsById` of `services/products.ts` the products
  of the lines of a draft.
- The collapsed details of a form (the rule "детайлите са скрити" of the flow sketches) are `DetailsSummary` with
  `SummaryValue` of `components/details-summary.tsx`. A list that comes by a cursor takes its query from
  `cursorPagesOptions` of `services/cursor-pages.ts`. A dialog opened without a trigger gives the focus back to the
  button that opened it with `useReturnFocus` of `components/use-return-focus.ts`.
- The parts of the lists (INV-109, `components`): `DataTable` (TanStack Table; `empty` required; the skeleton
  after 200 ms; the error with the number of the request; virtual over 100 rows, `onLoadMore` near the end; the row
  „Общо“ from `totals` of the server; a row opens with a click or Enter; the search is `SearchField`; `headerHidden`
  for the column of the actions of a row), `MoneyCell` and `StatusBadge`. A sum is shown only through `helpers/money`
  (`formatMoney`, the one place that works on sums; `formatUnitPrice` for the price of one unit, a decimal text of the
  api).
- `apps/web/.storybook` (INV-212): Storybook of the shared components, drawn by the theme and the fonts of the app
  (`components/theme.css`, `components/fonts.ts`). A component of `components` is one file with its stories next to it
  (`<name>.stories.tsx`, title `components/<Name>`; the pattern is `button.stories.tsx`); `components` has no common
  `index`. A story keeps the lint rules of a screen (no arbitrary Tailwind value, no inline style), though it sits in
  `components`. `apps/web/src/stories.test.tsx` shows every story of every `*.stories.tsx` and runs axe on it (a new
  file is in it by itself); `e2e/storybook.test.mjs` builds Storybook and runs axe with the contrast in Chromium
  (`e2e/support/storybook.mjs` builds, serves and opens a story; the browser tests of shared parts over their stories,
  as `e2e/shell-components-browser.test.mjs`, use it too, and in one run of `node --test` they share one build). The
  app never imports a story. The parts of the frame of a screen (INV-213): `logo`, `icon-button`, `nav-pills`,
  `firm-dot`, `firm-pill`, `page-header`; a link in them is a router `Link` given through `asChild` (`back` of
  `PageHeader`, `link` of `ListRow`). The parts for data (INV-214): `kpi-tile` (`KpiTile`, the row `KpiTiles`),
  `list-row`, `key-value-list` (`KeyValueList`, `KeyValue`), `section-label`. The parts that show what the AI did
  (INV-216): `ai-line` (`AiLine`), `ai-box` (`AiBox`; the level of its heading and its buttons come from the screen).
  The virtual body of a long table (INV-88; ADR-001 §15): `virtual-table-body` (`VirtualTableBody`, the page scrolls).
- `e2e/`: repo-level tests, run by `pnpm test`: `*.test.mjs` on `node --test`; the Playwright scenarios in
  `e2e/scenarios/` (one `*.spec.ts` per scenario, `@smoke` for staging), the framework checks in `e2e/framework/`, the
  helpers in `e2e/support/`, the fake answers in `e2e/fixtures/`.
- `tools/e2e/`: the E2E framework: `pnpm e2e` starts the local stack (Postgres, Auth and Mailpit in Docker, the api and
  web built from the code, the fake VIES, the files in a folder: `FILES_DRIVER=local`, `E2E_FILES_DIR`), runs Playwright (`playwright.config.ts`) and stops the stack;
  `pnpm e2e:staging` runs the `@smoke` scenarios against staging. Failure files go to `e2e-results/` (git-ignored).
- `fixtures/etalons/`: the accountant's reference outputs. Locked.

Packages may import (ADR-002 Backend и API): `shared` nothing of ours; `domain` only `shared`; `db` only `shared`;
`apps/api` `shared`, `domain`, `db`; `apps/web` only `shared`. No cycles.

## Commands (from the root)

- `pnpm install`: install everything (CI uses `--frozen-lockfile`).
- `pnpm dev`: start web (Vite, http://localhost:5173) and api (NestJS, port 3000; `GET /health`, routes under `/api/v1`).
- `pnpm build`: build every package.
- `pnpm --filter @invoicely/web storybook`: Storybook on http://localhost:6006; `pnpm --filter @invoicely/web
  build-storybook` builds it into `apps/web/storybook-static` (git-ignored; `pnpm test` runs the build).
- `pnpm typecheck`: `tsc` in every workspace.
- `pnpm lint`: ESLint and dependency-cruiser (`.dependency-cruiser.mjs`); both run, either one makes it red.
- `pnpm test`: three scripts one after another: `pnpm test:unit` (`vitest run` over `packages/**` and `apps/**`),
  `pnpm test:repo` (Chromium, `pnpm e2e:chromium`, then the `e2e/` suite on `node --test`; all of it, or with
  `TEST_SHARD=1/2` the first of two parts of its files) and `pnpm test:scenarios`
  (Chromium, then `pnpm e2e`; needs Docker; outside CI without Docker the scenarios are skipped).
- `pnpm e2e`: the Playwright scenarios against the local stack; `pnpm e2e:staging`: the `@smoke` ones against staging.
- `pnpm seed:staging`: gives the staging test account the workspace "Тестова кантора" with the companies "Фирма А
  ЕООД" and "Фирма Б ООД" (made-up ЕИК) through the api
  (`tools/staging/seed.mjs`; idempotent; without the account in the environment or `~/.invoicely/staging-test.env` it
  skips).
- CI runs `pnpm typecheck`, `pnpm lint` and the three scripts of `pnpm test`, as jobs side by side: types, lint and
  `test:unit`; `test:repo` in two jobs (`TEST_SHARD=1/2` and `2/2`, which the script gives to `node --test`);
  `test:scenarios` in three (the scenarios in two parts with `--shard`, the `@clock` ones in a job of their own). All
  must pass on every PR.

## Modules and data ownership (ADR-011 Модули и собственост на данните)

**Levels.** A module uses modules of a lower level; within its level only those in "Uses also". Every module uses
`workspaces` (the access guard) and `audit`; `workspaces` uses only `audit`; `audit` uses nothing. No cycles.
`.dependency-cruiser.mjs` holds this table as data: change ADR-011 first, then the table.

| Level | Module | Does | Owns (tables) | Queues | Uses also |
| -- | -- | -- | -- | -- | -- |
| L0 | workspaces | workspaces, members, invitations, access to companies | `users`, `workspaces`, `workspace_members`, `invitations`, `company_access` | | |
| L0 | audit | the audit log | `audit_log` (written by a trigger) | `audit.partitions` | |
| L0 | files | files in Storage | `files` | | |
| L0 | chart | chart of accounts and reference rules | `chart_accounts`, `chart_templates`, `categories`, `posting_rules`, `company_posting_rules`, `vat_treatments`, `parameters` | | |
| L0 | periods | periods, locking, submissions, deadline rules | `periods`, `submissions`, `fiscal_years`, `holidays`, `deadline_rules` | | |
| L0 | companies | companies, vehicles, VAT regime, transfers, bank accounts | `companies`, `vehicles`, `bank_accounts`, `company_vat_regimes`, `company_transfers` | | chart, periods |
| L1 | counterparties | counterparties, IBANs, VIES | `counterparties`, `counterparty_ibans`, `vies_checks` | | |
| L1 | documents | incoming and outgoing documents, AI extraction, company memory | `documents`, `document_lines`, `document_kinds`, `products`, `ai_extractions`, `company_memory` | `documents.extract` | counterparties |
| L1 | invoicing | issuing: sequences, numbers, the issued invoices, PDF | `number_sequences`, `issued_numbers` | `invoicing.pdf` | counterparties, documents |
| L2 | posting | posting; the only writer of journal entries | `journal_entries`, `journal_lines`, `manual_entries`, `manual_entry_lines` | `posting.batch-book` | |
| L2 | bank | statements, transactions, payments, settlements | `import_mappings`, `bank_statements`, `bank_transactions`, `payments`, `settlements` | `bank.import` | posting |
| L2 | vat | VAT journals, return, VIES, NAP files, refunds, partial credit | `vat_returns`, `vat_refund_balances`, `vat_refund_uses`, `vat_credit_coefficients` | `vat.export` | bank |
| L2 | payroll | employees, contracts, payroll, NOI | `employees`, `employment_contracts`, `payroll_items` | with the payroll stage | posting |
| L3 | tasks | deadlines, tasks, company state for the dashboard | `deadlines`, `tasks`, `company_states` | `tasks.nightly`, `tasks.refresh` | |
| L3 | checks | checks and findings | `findings` | `checks.run`, `checks.ai-review`, `checks.dead-letter` | tasks |
| L3 | reports | reports, read only | | | |
| L3 | onboarding | onboarding and back import | `onboarding_imports`, `import_consents` | `onboarding.import` | |
| L3 | dashboard | the dashboard; the only read across companies | | | tasks |

Infrastructure (`apps/api/src/common`, not a module): `common/jobs` owns `operations` (INV-87 made the table and
reads it through `operationsQueries`; INV-86 writes it for `tasks.refresh`, migration 0022) and the queue `jobs.cleanup`;
`common/idempotency` owns `idempotency_keys`; `common/mail` owns the queue `mail.send`; `common/db` is the database
client and the transactions; `common/reference` (INV-119) gives `inForceOn`, the one condition "this row of a
reference table is in force on a date" for the queries of the modules. `checks.run` belongs to `checks` but is enqueued only through `enqueueChecks` in
`common/jobs`.

**Ownership.** Every table and every queue has exactly one owner; only the owner writes the table and handles the queue.
Others read through the owner's `<module>.queries.ts` (ready objects, not Drizzle rows) and write through its service.
The repository is private to its module. `packages/db/owners.ts` lists the owner of every table, and
`packages/db/owners.test.ts` fails CI for a table without an owner or with two. A new module, table or queue goes into
ADR-011 first, then into `owners.ts` and the code.

**Module files.** `<module>.controller.ts` (routes), `<module>.service.ts` (scenarios; the only writer of the module's
tables), `<module>.repository.ts` (private queries), `<module>.queries.ts` (read-only queries for others),
`<module>.jobs.ts` (the handlers of its queues, named `<module>.*`, given with `Jobs.register`; the settings of every
queue, with explicit retries and backoff, are in `common/jobs/queues.ts`, the table of ADR-002 §6), `<module>.module.ts`,
`index.ts`.
`drizzle-orm` and raw SQL are allowed only in `*.repository.ts`, `*.queries.ts` and `common/db` (ESLint).

**One name for one thing.** A module's name is the same in its folder, its Nest module (`DocumentsModule`), the prefix of
its queues and its table exports. Routes use the words of the Речник. A second name for the same thing is forbidden:
`posting`, `posting.*` and `/journal-entries`, never `journal/`, `ledger.post` or `/entries`.

**Keep it current.** This map and the comment at the top of each module's `index.ts` change in the same PR as the code.

## Rules

- Money is integer euro cents, through `packages/domain` money helpers. Euro only; no lev, no floats.
- `fixtures/etalons/` is locked: never edit, reformat or regenerate it.
- Strict TypeScript: no `any`, no `@ts-ignore`, no non-null assertions.
- `.github/` belongs to Yoan; agents do not change it.
- Add a dependency only when a task or ADR needs it.
- Secret scan (gitleaks): three cases. (1) Before you write a made-up value in a test: do not name it `*_KEY`,
  `*_TOKEN` or `*_SECRET` and do not make it look like a key (a long random string) when another value works. (2) The
  value is only in the working copy: put the comment `gitleaks:allow` on the same line; it survives the squash merge.
  (3) The value is already in an earlier commit of this branch: besides (2), add to `.gitleaksignore` the fingerprint
  the check's log gives, `<commit>:<file>:<rule>:<line>`, with a comment that it is needed only until the branch is
  merged. That line is allowed in every task, whatever its scope criterion says. Never force push or rewrite history.

ADRs referred to: ADR-001 Frontend архитектура, ADR-002 Backend и API, ADR-003 Модел на данните, ADR-011 Модули и
собственост на данните.
