# invoicely

Счетоводна и фактурираща платформа за български счетоводители. Продуктовото repo: web, API, домейн ядро, база, тестове и CI.

## Локално пускане

Нужни са Node 22 и pnpm 10.34.9. След `pnpm install` една команда пуска web и API:

```sh
pnpm dev
```

Web (Vite) е на http://localhost:5173 и показва входа. API (NestJS) е на http://localhost:3000: `GET /health` връща 200, а маршрутите са под `/api/v1`.

API иска база: без `MIGRATIONS_DATABASE_URL` и `DATABASE_URL` спира при старта и казва коя променлива липсва. При
всеки старт API първо пуска новите миграции (`packages/db/migrations`) с ролята `app_owner` и чак после приема заявки;
неуспешна миграция спира старта. Локално това е Postgres на Supabase CLI с ролите `app_owner` (LOGIN, CREATEROLE,
BYPASSRLS, CREATE на базата) и `app_api` (LOGIN, NOBYPASSRLS); `app_worker` и `audit_writer` ги създава миграцията.
`GET /health/ready` връща 200, когато базата отговаря, и 503, когато не. Проверката на ролите (схема `app` затворена,
`public` празна): `pnpm --filter @invoicely/db run check:roles` с `MIGRATIONS_DATABASE_URL` на базата.

Входът е през Supabase Auth. За да работи локално, web иска `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` (например в `apps/web/.env.local`, който не влиза в git), а api иска `SUPABASE_URL`: с публичните ключове на този проект (JWKS) api проверява токена от входа. Без `SUPABASE_URL` всеки защитен маршрут, например `GET /api/v1/me`, връща 401.

Проверките на CI: `pnpm typecheck`, `pnpm lint`, `pnpm test`. Картата на repo-то и правилата са в `CLAUDE.md`.

## Staging

Staging е в Render, по ADR-013 (Хостинг, данни и операции). Услугите са описани в `render.yaml` (Render Blueprint):

- web: https://invoicely-web.onrender.com (static site, раздава се през CDN на Render);
- api: https://invoicely-api-maco.onrender.com (web service от `Dockerfile`, регион Франкфурт, план `free`), `GET /health`.

Нов деплой: всяко сливане в `main` пуска сам деплой на двете услуги до няколко минути; ръчна стъпка няма. Web взима
адреса на api от `VITE_API_URL`, а api приема заявки (CORS) само от `WEB_ORIGIN`; и двете са в `render.yaml`. Ако
Render даде друг адрес на услуга, той се сменя в `render.yaml` и тук. На план `free` api заспива след 15 минути без
заявки и първата заявка след това чака около минута. Тайните не са в `render.yaml`: те са `sync: false` и Йоан ги
слага в Render. Всички тайни и откъде се взимат:

| Тайна | Услуга | Откъде |
| -- | -- | -- |
| `VITE_SUPABASE_URL` | web | Supabase, staging проектът, Project Settings → API: адресът на проекта |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | web | Supabase, staging проектът, Project Settings → API Keys: публичният (publishable) ключ |
| `SUPABASE_URL` | api | същият адрес на проекта; с него api проверява токена от входа (JWKS) |
| `MIGRATIONS_DATABASE_URL` | api | адресът на базата за ролята `app_owner` (миграциите при старта на api) |
| `DATABASE_URL` | api | адресът на базата за ролята `app_api` (заявките, под RLS) |

Двата адреса на базата са през session pooler-а на Supabase (Connect → Session pooler), порт 5432, никога през
transaction pooler-а на порт 6543: `postgresql://<роля>.<project ref>:<парола>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`,
с `<роля>` `app_owner` или `app_api`. Паролите на двете роли са само в Render; в repo-то няма парола на роля или адрес
с парола. Ролите и тайните на staging са сложени на 30.11.2026.

E2E тестът за входа на staging (`e2e/login-staging.test.mjs`) чете тестовия акаунт от `STAGING_TEST_EMAIL` и
`STAGING_TEST_PASSWORD`; без тях се прескача сам.

Агентите, които го изграждат, са в отделното repo `invoicely-agents`. Документацията (Discovery, етапи, спецификации, ADR) е в Linear.
