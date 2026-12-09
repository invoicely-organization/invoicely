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

## Вид и компоненти

Web е с shadcn/ui (стил `new-york`, икони lucide) върху Radix и Tailwind v4 (ADR-001). Видът следва одобрения
прототип: сив фон (`bg-canvas`), бели карти без рамка и сянка, всичко кликаемо е „хапче“ (`rounded-full`), оранжевото
е само за едното главно действие на екрана.

- **Темата** е един файл: `apps/web/src/components/theme.css`. В него са всички токени като CSS променливи и `@theme` на
  Tailwind: цветовете (`canvas`, `background`, `foreground`, `primary`, `secondary`, `muted`, `accent`, `chip`, `inverse`,
  `destructive`, `success`, `warning` и меките им `*-soft`, `border`, `input`, `ring`), шрифтовете (Onest за текста,
  Manrope за заглавия през `font-display`, JetBrains Mono за ЕИК и номера през `font-mono`), размерите на текста
  (`text-2xs` … `text-4xl`, `text-display`, `text-kpi`), радиусите (`rounded-xs` … `rounded-4xl`), двете сенки
  (`shadow-xs`, `shadow-lg`), контурите на хапчетата (`inset-shadow-line*`), ширините (`max-w-content`,
  `max-w-narrow`, `max-w-dialog`, `max-w-popover`) и отстъпът на картата (`p-card`, `gap-stack`). Екраните ползват
  класовете на токените (`bg-primary`, `text-muted-foreground`, `rounded-lg`); смяна на стойност в темата сменя всеки
  екран. Разстоянията и размерите са от скалата на Tailwind; нов размер или цвят се добавя като токен в темата.
- **Компонентите** са в `apps/web/src/components` (button, input, label, card, dialog, dropdown-menu, select, alert,
  avatar, badge, table, skeleton и известията `sonner`), а общите компоненти над тях, като `PageState` (празно,
  зареждане, грешка), са в `apps/web/src/components`.
- **Каркасът на екрана** се сглобява от общите части в `components` (INV-213): `Logo`, `IconButton`, `NavPills` с
  `NavPill`, `FirmDot`, `FirmPill` и `PageHeader` (връзка назад, заглавието `h1`, приглушен ред, действия вдясно).
  Нямат свои текстове и адреси: надписите идват от `i18n/bg.json` през `t()`, а връзката е `Link` на рутера, подаден през
  `asChild` (при `PageHeader` през `back`).
- **Нов компонент от shadcn:** от `apps/web` се пуска `pnpm dlx shadcn@latest add <компонент>`, например
  `pnpm dlx shadcn@latest add tooltip`. Настройките са в `apps/web/components.json` и CLI-то слага файла в
  `src/components`. След това: зависимостите `@radix-ui/*` влизат в `apps/web/package.json`, а в кода на компонента не
  остава буквален цвят.

Четирите забрани (нарушението прави `pnpm lint` или `pnpm test` червен):

1. Без произволни стойности в класовете на Tailwind извън базовите части на темата (списъкът `themeParts` в
   `eslint.config.mjs`: компонентите на shadcn/ui и частите до тях) (`w-[13px]`, `mt-[7px]`, `bg-[#f97316]`): ESLint
   правило `invoicely/no-arbitrary-tailwind-values`, което казва да се ползва токен от темата.
2. Без inline `style={{…}}` извън същите базови части: ESLint (`no-restricted-syntax`).
3. Без директен внос на `@radix-ui/*` извън `components`; компонентът се взима от `components`: ESLint
   (`no-restricted-imports`).
4. Без буквален цвят (`#hex`, `rgb()`, `hsl()`) в `apps/web/src` извън файла на темата: тестът
   `e2e/visual-foundation-rules.test.mjs` в `pnpm test`.

## Договор

Web и API стъпват на един договор между тях (ADR-001, ADR-002): zod схемите и регистърът на маршрутите.

- **Регистърът** е в `packages/shared/src/api/`: `routes.ts` е списъкът с маршрутите, `primitives.ts` са общите тухли
  (пари в центове, счетоводна дата, период, UUID, курс, списък с `items`, `nextCursor` и `totals`), а `errors.ts` е
  формата на грешката и `ERROR_CODES`.
- **Нов маршрут** е един запис в `routes.ts`: `name` (operationId, например `listDocuments`), `method`, `path` без
  `/api/v1` и с `{param}`, `module`, `access` (`read` или `write`), `idempotencyKey`, схемите `params`, `query`, `body`
  и `response` и възможните `errors`. После се пуска `pnpm contract:build`, който пише `packages/shared/openapi.json` и
  генерира клиента с Orval в `apps/web/src/services/generated/` (типове и TanStack Query hooks; ключът на всеки маршрут
  под `/companies/{companyId}` започва с `["company", companyId]`). Генерираният код не се пипа на ръка.
- **Проверките** (в `pnpm test`): `pnpm contract:check` пада с „Договорът е променен: пусни pnpm
  contract:build“, ако `openapi.json` или клиентът не са актуални; всеки mock минава през схемата на отговора си; маршрут
  в api под `/api/v1`, който не е в регистъра, чупи теста и казва кой е адресът. В тестовете на api
  `expectMatchesContract(route, response)` проверява отговора.
- **Грешка по поле с код** (`INVALID_DATE`, `REASON_REQUIRED`, ...): схемата го дава като `.refine(..., { error:
  "<текстът>", params: { code: "<кодът>" } })`, а api го слага в `details.fields[].code` на `VALIDATION_FAILED`.
- **В api** входът се проверява със схемата от регистъра (`ZodValidationPipe` от `apps/api/src/common/validation`), а
  грешките са `AppError` и излизат през един филтър във формата `{ "error": { "code", "message", "details" } }`.
- **В web** заявките минават само през `apps/web/src/services` (`apiFetch`, `ApiError`, `useIntent()` за
  `Idempotency-Key`).
- **MSW:** `pnpm dev:mock` пуска web с подменени отговори. Handlers са в `apps/web/src/services/mocks/` (по един файл
  на ресурс, с измислени, но правдоподобни данни); `mocks/enabled.ts` казва кои ресурси са подменени, а задачата
  „Свързване“ на ресурса го маха оттам. Обикновеният `pnpm dev` и production build са без MSW.
- **Правилото:** `packages/shared` се сменя само в задачи „Договор“; UI и API задачите стъпват на него и не го пипат.

## Примерни документи

Документите на M3 се строят и проверяват само с измислени файлове: истински документи на клиенти не влизат в repo-то
(ADR-002, ADR-013). Десетте примерни файла (фактури, касов бон, празна страница) и `samples.json` с вярните им стойности
са в `apps/api/fixtures/documents/samples/`. Прави ги генераторът в `apps/api/scripts/samples/` (скрипт за разработка, не
част от api):

```sh
pnpm --filter @invoicely/api samples:generate
```

- Файловете не се редактират на ръка: стойностите са в `apps/api/scripts/samples/data.ts`; след промяна там командата се
  пуска пак и новите файлове влизат в същия PR. Номерата, датите, сумите и имената са обвързващи за E2E сценариите на M3.
- Командата дава същите байтове при всяко пускане (датата на създаване на PDF-ите е 01.12.2026, случайни стойности няма).
  Тестът `apps/api/scripts/samples/samples.test.ts` ги прави наново във временна папка и пада, ако sha256 на някой файл се
  различава от записания. С `SAMPLES_OUT_DIR=<абсолютна папка>` файловете отиват там.
- `samples.json` минава през zod схемата `apps/api/scripts/samples/schema.ts`; сумите са в цели центове.
- Шрифтът с кирилица е DejaVu Sans 2.37 (`DejaVuSans.ttf` и `DejaVuSans-Bold.ttf`, от npm пакета `dejavu-fonts-ttf`),
  записан в `apps/api/scripts/samples/fonts/` с лиценза си `LICENSE`: DejaVu Fonts License, производен на Bitstream
  Vera (свободен за копиране и разпространение).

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
| `SUPABASE_SECRET_KEY` | api | Supabase, staging проектът, Project Settings → API Keys: тайният (secret) ключ; с него api подписва адресите на файловете в Storage. Никога в web |

Двата адреса на базата са през session pooler-а на Supabase (Connect → Session pooler), порт 5432, никога през
transaction pooler-а на порт 6543: `postgresql://<роля>.<project ref>:<парола>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`,
с `<роля>` `app_owner` или `app_api`. Паролите на двете роли са само в Render; в repo-то няма парола на роля или адрес
с парола. Ролите и тайните на staging са сложени на 30.11.2026.

Файловете (INV-125): със `SUPABASE_SECRET_KEY` api пази файловете на фирмите (PDF-ите на издадените документи) в
частната кофа `company-files` на Supabase Storage, която създава сам при старт, ако я няма, и издава подписан адрес за
сваляне, валиден 5 минути. Без ключа api тръгва и работи както преди; само записът и свалянето на файл отговарят с
503 `STORAGE_NOT_CONFIGURED` („Файловете не са настроени. Опитай по-късно.“), а логът при старт казва „Storage не е
настроен: липсва SUPABASE_SECRET_KEY“. С ключ, който Storage не приема, api също тръгва, а логът казва, че кофата не е
проверена. Локално и в тестовете файловете са в папка на диска: `FILES_DRIVER=local` и `FILES_LOCAL_DIR=<папка>`
(без `FILES_DRIVER` api работи със Supabase Storage).

Входът на staging се проверява от сценарий S-01 с `pnpm e2e:staging` (виж „E2E сценарии“).

Регистрацията (екранът „Регистрация“) праща писмото за потвърждение през Supabase Auth: ако то не стига на staging,
това е настройката за SMTP в Supabase, не код. След деплой `pnpm seed:staging` дава на тестовия акаунт кантора
„Тестова кантора“: влиза с акаунта, вика `GET /api/v1/me` (първата заявка създава кантората) и сменя името ѝ, ако е
друго; повторното пускане не сменя нищо. Иска `STAGING_TEST_EMAIL`, `STAGING_TEST_PASSWORD`, `STAGING_SUPABASE_URL` и
`STAGING_SUPABASE_PUBLISHABLE_KEY` (публичният ключ на staging проекта) в средата или в `~/.invoicely/staging-test.env`;
без тях се прескача със съобщение.

Поканите в екипа („Кантора“ → „Екип“) разчитат на две настройки на Supabase Auth, които са в проекта, не в кода:
потвърждението на имейла е включено (Authentication → Sign In / Providers → Email → „Confirm email“), защото поканата
се приема само с вход със същия, потвърден имейл; и адресът на web е „Site URL“ (Authentication → URL Configuration),
защото писмото за потвърждение на поканения води към `/login?redirect=/invitations/…` на същия адрес. Линка на
поканата го копира и праща този, който кани; api не праща писма.

## E2E сценарии

Сценариите от документа „Регресионни сценарии (E2E)“ вървят в Chromium с Playwright. Всеки е файл в `e2e/scenarios/`
(например `s01-vhod.spec.ts`), а тези за staging имат етикет `@smoke`. Рамката е в `tools/e2e/` и `playwright.config.ts`.

- **Локално и във всеки PR:** `pnpm e2e`. `pnpm test` го пуска след vitest и `e2e/**/*.test.mjs`. Командата вдига
  локален стек, пуска всички сценарии и проверките на рамката (`e2e/framework/`) и спира стека. Стекът: Postgres, Auth
  (GoTrue) и пощенска кутия (Mailpit) в Docker, с ролите и миграциите, както ги пуска api при старт; api и web,
  построени от кода; подменен VIES с отговорите от `e2e/fixtures/vies.json`. Днес в стека е 30.11.2026, 10:00 софийско
  време. Сценарий може да го смени през `/api/v1/test/clock`, който съществува само в стека. Изходът казва колко време
  отне стекът, Chromium и сценариите.
- **Срещу staging:** `pnpm e2e:staging`. Пуска само `@smoke` сценариите срещу `STAGING_WEB_URL` и `STAGING_API_URL`
  (без тях: адресите от „Staging“). Тестовият акаунт е в `STAGING_TEST_EMAIL` и `STAGING_TEST_PASSWORD` или в
  `~/.invoicely/staging-test.env`; без тях командата не пуска нищо и завършва с код 0. Първо събужда api (`GET /health`,
  до 3 минути). Имейлът и паролата не се пишат в изхода и във файловете: при staging няма trace и screenshot.
- **Какво трябва на машината:** Node 22, pnpm и Docker. Chromium се сваля от `pnpm test` (`pnpm e2e:chromium` и
  `pnpm e2e`). Без Docker извън CI сценариите се прескачат със „E2E сценариите са прескочени: няма Docker. Вървят в
  CI.“. В CI без Docker или Chromium `pnpm test` пада.
- **При падане:** изходът назовава сценария и стъпката („S-01, стъпка 3“), адреса на страницата, очаквания текст и
  последните 50 реда от лога на api. Trace, screenshot и логовете на api, web и контейнерите са в
  `e2e-results/run-<прогон>/` (в `.gitignore`), а пътят е последният ред на изхода. Trace-ът се отваря с
  `pnpm exec playwright show-trace <файл>.zip`.

Агентите, които го изграждат, са в отделното repo `invoicely-agents`. Документацията (Discovery, етапи, спецификации, ADR) е в Linear.
