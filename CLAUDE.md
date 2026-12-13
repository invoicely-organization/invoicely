# Invoicely

Accounting and invoicing for Bulgarian accountants. Screen texts are in Bulgarian, code names in English.

## Stack and layout

pnpm monorepo, strict TypeScript, Node 22.

- `apps/web`: React + Vite frontend (Storybook for components).
- `apps/api`: NestJS API, routes under `/api/v1`.
- `packages/shared`: the API contract (OpenAPI + generated client).
- `packages/domain`: domain logic.
- `packages/db`: Postgres schema and migrations (Supabase).
- `docs/sources/`: the product idea, ADR drafts, law sources and flow sketches (see its README).

## Commands (from the root)

- `pnpm install`, `pnpm dev` (web on :5173, api on :3000), `pnpm build`
- `pnpm typecheck`, `pnpm lint` (ESLint + dependency-cruiser), `pnpm test` (Vitest)
- `pnpm contract:build` after changing an API route or schema in `packages/shared`; `pnpm contract:check` fails when the
  generated client is stale.

CI runs typecheck, lint, contract:check and test on every PR.
