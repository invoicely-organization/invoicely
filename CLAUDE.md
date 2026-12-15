# Invoicely

Accounting and invoicing for Bulgarian accountants. Screen texts are in Bulgarian, code names in English.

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
- `pnpm contract:build` after changing an API route or schema in `packages/shared`; `pnpm contract:check` fails when the
  generated client is stale.

CI runs typecheck, lint, contract:check and test on every PR.

## Staging

Agents operate staging themselves, as README "Staging" describes: the database through the Supabase MCP tools (project
`invoicely-staging`), the services through the Render MCP tools (`invoicely-api`, `invoicely-web`), and the test data
with `pnpm seed:staging`. Staging data is test data.

## Agent skills

### Issue tracker

Issues live in Linear, team INV, via the Linear MCP tools. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) as INV team labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
