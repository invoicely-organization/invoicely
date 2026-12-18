# Invoicely

Accounting software for Bulgarian companies, run by their owners or their accountants. Screen texts are in Bulgarian,
code names in English.

Every screen works on a phone (375px wide) as well as on a desktop: no sideways scrolling except inside a wide table.
A prototype shows each variant at phone width, a spec puts it in the acceptance criteria of every ticket with screens,
and the agent checks each changed screen at phone width in the running app (`pnpm dev`) before merging, and again on
staging after the merge (staging deploys only from `main`).

## What Invoicely is

Invoicely is complete accounting software for Bulgarian companies that trade with Bulgarian, EU and other foreign
companies. A person runs their own companies, alone or with an accountant, from the invoice and the expense to the
monthly and annual closing. Invoicely files everything the law requires with НАП and the other institutions (НОИ, НСИ,
Търговски регистър, the municipality, БНБ, Агенция „Митници“) and keeps the входящ номер or protocol as proof. It also runs the company's operations:
employees, contracts, assets. For every cent it shows where it came from, where it went, to whom and why. Nobody needs
another accounting program.

Two kinds of customers: a person with their own companies, and an accounting office with many companies and colleagues.

The areas of the finished product:

- Login, companies and access.
- Sales invoices, and structured e-invoices. From 1.7.2028 a VAT-registered supplier established in Bulgaria must
  send one to every buyer established in Bulgaria except a private person: a business, VAT-registered or not, another
  legal entity, or the state. A supplier without VAT registration must send one to the state (ЗДДС чл. 113, ал. 16–17).
- Expenses, from scanned documents and from received e-invoices.
- Posting and the chart of accounts.
- VAT: declaration, journals, VIES, protocols under ЗДДС art. 117, Intrastat.
- Obligations, payments, bank and cash, with one calendar of deadlines.
- Filing with the institutions: files, КЕП and power of attorney, входящ номер.
- Company taxes: advance payments, withholding tax, tax on expenses, the annual return.
- Reports and charts.
- Monthly and annual closing: the annual financial statements and their publication, the НСИ report, inventory, archive.
- SAF-T.
- Employees, payroll and social insurance.
- Contracts and recurring payments.
- Fixed assets and local taxes.
- Warehouse.
- Customs: EORI and customs declarations for trade outside the EU.

Not in the goal for now: fiscal receipts (Наредба Н-18), declaring beneficial owners, and registration or
deregistration under ЗДДС.

Which areas go into which release, and in what order, is only in Linear: one initiative per release, one project per
sector (see `docs/agents/issue-tracker.md`).

## Where the truth is

Several sessions work on this repo, often at the same time. Before acting on a decision or a status, check it against
what is recorded now, not only against what this session remembers:

1. `main`: `GLOSSARY.md`, `docs/adr/` and this file hold the decisions and rules.
2. Linear: the spec and its tickets hold what work exists and how far it got.
3. Memory: Yoan's preferences and pointers.
4. This conversation: what Yoan said here.

Read the conversation too. When it disagrees with what is recorded, the record may be stale or the conversation may hold
a newer decision: say which, and ask Yoan before acting on either. A decision made in a session goes into `main` or
Linear in the same session, so the next session finds it.

Before merging, check the change against `GLOSSARY.md`, `docs/adr/`, this file and the open specs and tickets in
Linear. Where the change and a record disagree, bring them in line in the same PR or the same session, so `main` and
Linear never say different things. In the final report of the task, list every mismatch found and every record changed
because of one, under its own heading, so Yoan sees them and can correct them.

## Stack and layout

pnpm monorepo, strict TypeScript, Node 22.

- `apps/web`: React + Vite frontend (Storybook for components).
- `apps/api`: NestJS API, routes under `/api/v1`.
- `packages/shared`: the API contract (OpenAPI + generated client).
- `packages/domain`: domain logic.
- `packages/db`: Postgres schema and migrations (Supabase).

## Commands (from the root)

- `pnpm install`, `pnpm dev` (web on :5173, api on :3000), `pnpm build`
- `pnpm typecheck`, `pnpm lint` (ESLint + dependency-cruiser), `pnpm test` (Vitest)
- The tests that issue the sample sales documents and upload expenses into a real database run only with `TEST_MIGRATIONS_DATABASE_URL`
  and `TEST_DATABASE_URL` of an empty test Postgres (README "Локално пускане"); without them `pnpm test` skips them.
  CI gives them a Postgres and fails without it.
- `pnpm contract:build` after changing an API route or schema in `packages/shared`; `pnpm contract:check` fails when the
  generated client is stale.

CI runs typecheck, lint, contract:check and test on every PR.

## Staging

Agents operate staging themselves, as README "Staging" describes: the database through the Supabase MCP tools (project
`invoicely-staging`), the services through the Render MCP tools (`invoicely-api`, `invoicely-staging-web`), and the test data
with `pnpm seed:staging`. Staging data is test data.

## Agent skills

### Issue tracker

Issues live in Linear, team INV, via the Linear MCP tools. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as INV team labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
