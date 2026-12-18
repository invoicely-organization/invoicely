# invoicely

Счетоводство и фактуриране за български фирми: web, API, домейн, база, тестове и CI.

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
Миграциите започват отначало с една начална (`0000_initial.sql`). Локална база от старата верига не се мигрира, а се
пресъздава: `DROP SCHEMA IF EXISTS app, pgboss, drizzle CASCADE;` като `postgres`, ролите остават, и при следващия
старт api пуска началната миграция в празната база.

Входът е през Supabase Auth. За да работи локално, web иска `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY` (например в `apps/web/.env.local`, който не влиза в git), а api иска `SUPABASE_URL`: с публичните ключове на този проект (JWKS) api проверява токена от входа. Без `SUPABASE_URL` всеки защитен маршрут, например `GET /api/v1/me`, връща 401.

Проверките на CI: `pnpm typecheck`, `pnpm lint`, `pnpm contract:check` и `pnpm test`. Картата на repo-то и правилата са в `CLAUDE.md`.

Част от тестовете работят в истинска база: издават примерните документи
(`apps/api/src/modules/invoicing/sales-document-samples.test.ts`) качват разходи
(`apps/api/src/modules/documents/expense-upload.test.ts`) и ги попълват през формата
(`apps/api/src/modules/documents/expense-drawer.test.ts`). Тръгват само с `TEST_MIGRATIONS_DATABASE_URL` (ролята `app_owner`) и `TEST_DATABASE_URL` (ролята `app_api`) на празна
тестова база със същите две роли; без тях `pnpm test` ги пропуска. CI им дава Postgres 17 и пада, ако ги няма.

## Вид и компоненти

Web е с shadcn/ui (стил `new-york`, икони lucide) върху Radix и Tailwind v4. Видът следва одобрения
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
- **Каркасът на екрана** се сглобява от общите части в `components`: `Logo`, `IconButton`, `NavPills` с
  `NavPill`, `FirmDot`, `FirmPill` и `PageHeader` (връзка назад, заглавието `h1`, приглушен ред, действия вдясно).
  Нямат свои текстове и адреси: надписите идват от `i18n/bg.json` през `t()`, а връзката е `Link` на рутера, подаден през
  `asChild` (при `PageHeader` през `back`).
- **Нов компонент от shadcn:** от `apps/web` се пуска `pnpm dlx shadcn@latest add <компонент>`, например
  `pnpm dlx shadcn@latest add tooltip`. Настройките са в `apps/web/components.json` и CLI-то слага файла в
  `src/components`. След това: зависимостите `@radix-ui/*` влизат в `apps/web/package.json`, а в кода на компонента не
  остава буквален цвят.

Четирите забрани (първите три правят `pnpm lint` червен, четвъртата я спира ревюто в CI):

1. Без произволни стойности в класовете на Tailwind извън базовите части на темата (списъкът `themeParts` в
   `eslint.config.mjs`: компонентите на shadcn/ui и частите до тях) (`w-[13px]`, `mt-[7px]`, `bg-[#f97316]`): ESLint
   правило `invoicely/no-arbitrary-tailwind-values`, което казва да се ползва токен от темата.
2. Без inline `style={{…}}` извън същите базови части: ESLint (`no-restricted-syntax`).
3. Без директен внос на `@radix-ui/*` извън `components`; компонентът се взима от `components`: ESLint
   (`no-restricted-imports`).
4. Без буквален цвят (`#hex`, `rgb()`, `hsl()`) в `apps/web/src` извън файла на темата.

## Договорът между web и API

Web и API стъпват на един договор между тях : zod схемите и регистърът на маршрутите.

- **Регистърът** е в `packages/shared/src/api/`: `routes.ts` е списъкът с маршрутите, `primitives.ts` са общите тухли
  (пари в центове, счетоводна дата, период, UUID, курс, списък с `items`, `nextCursor` и `totals`), а `errors.ts` е
  формата на грешката и `ERROR_CODES`.
- **Нов маршрут** е един запис в `routes.ts`: `name` (operationId, например `listDocuments`), `method`, `path` без
  `/api/v1` и с `{param}`, `module`, `access` (`read` или `write`), `idempotencyKey`, схемите `params`, `query`, `body`
  и `response` и възможните `errors`. После се пуска `pnpm contract:build`, който пише `packages/shared/openapi.json` и
  генерира клиента с Orval в `apps/web/src/services/generated/` (типове и TanStack Query hooks; ключът на всеки маршрут
  под `/companies/{companyId}` започва с `["company", companyId]`). Генерираният код не се пипа на ръка.
- **Проверката** (в CI): `pnpm contract:check` пада с „Договорът е променен: пусни pnpm contract:build“, ако
  `openapi.json` или клиентът не са актуални.
- **Грешка по поле с код** (`INVALID_DATE`, `REASON_REQUIRED`, ...): схемата го дава като `.refine(..., { error:
  "<текстът>", params: { code: "<кодът>" } })`, а api го слага в `details.fields[].code` на `VALIDATION_FAILED`.
- **В api** входът се проверява със схемата от регистъра (`ZodValidationPipe` от `apps/api/src/common/validation`), а
  грешките са `AppError` и излизат през един филтър във формата `{ "error": { "code", "message", "details" } }`.
- **В web** заявките минават само през `apps/web/src/services` (`apiFetch`, `ApiError`, `useIntent()` за
  `Idempotency-Key`).
- **MSW:** `pnpm dev:mock` пуска web с подменени отговори. Handlers са в `apps/web/src/services/mocks/` (по един файл
  на ресурс, с измислени, но правдоподобни данни); `mocks/enabled.ts` казва кои ресурси са подменени. Обикновеният `pnpm dev` и production build са без MSW.

## Примерни документи

Сканирането на документи се строи и проверява само с измислени файлове: истински документи на клиенти не влизат в
repo-то. Четиринайсетте примерни файла (фактури, между които с две ставки, в долари, със зацапан номер и две в един файл,
касов бон, празна страница) и `samples.json` с вярните им стойности
са в `apps/api/fixtures/documents/samples/`. Прави ги генераторът в `apps/api/scripts/samples/` (скрипт за разработка, не
част от api):

```sh
pnpm --filter @invoicely/api samples:generate
```

- Файловете не се редактират на ръка: стойностите са в `apps/api/scripts/samples/data.ts`; след промяна там командата се
  пуска пак и новите файлове влизат в същия PR. Номерата, датите, сумите и имената са вярната стойност, с
  която се сверява сканирането.
- Командата дава същите байтове при всяко пускане (датата на създаване на PDF-ите е 01.12.2026, случайни стойности няма).
  Тестът `apps/api/scripts/samples/samples.test.ts` ги прави наново във временна папка и пада, ако sha256 на някой файл се
  различава от записания. С `SAMPLES_OUT_DIR=<абсолютна папка>` файловете отиват там.
- `samples.json` минава през zod схемата `apps/api/scripts/samples/schema.ts`; сумите са в цели центове.
- Шрифтът с кирилица е DejaVu Sans 2.37 (`DejaVuSans.ttf` и `DejaVuSans-Bold.ttf`, от npm пакета `dejavu-fonts-ttf`),
  записан в `apps/api/assets/fonts/` с лиценза си `LICENSE`: DejaVu Fonts License, производен на Bitstream
  Vera (свободен за копиране и разпространение).

Точността на сканирането се мери на ръка, извън CI, защото пита истинския модел и струва заявки:

```sh
ANTHROPIC_API_KEY=<ключ> pnpm --filter @invoicely/api scan:accuracy
```

Командата сканира всеки примерен файл с модела от `ANTHROPIC_MODEL` и печата Markdown: колко от полетата са прочетени
вярно, по поле, и всяко грешно прочетено с очакваната и прочетената стойност. Резултатът отива като коментар в
спецификацията, заедно с версията на подсказката (`apps/api/src/modules/documents/scan-prompt.ts`), и се мери наново
при всяка промяна на подсказката или на модела. След имената на файлове мери само тях; завършва с код 1, когато
има грешно поле или неуспяло сканиране. В тестовете командата върви срещу фалшив Messages API, никога срещу Claude.

За локална работа без ключ `EXPENSE_SCANNER=samples` включва скенер, който не пита модел: за примерен файл връща
вярните му стойности (и за файловете на seed-а в `futurex/`), а за всеки друг файл сканирането не успява. Никога не се слага на staging или в production.
Връща и мястото на всяко поле върху страницата (от `places` в `samples.json`, които генераторът измерва), за да се
виждат локално етикетите върху снимката; `dva-dokumenta.pdf` дава разход на втора страница, а `kasov-bon.png` няма
нито едно място. Този скенер свършва веднага: за да се види разход, докато AI сканира, статусът му се сменя на ръка
в локалната база (`update app.documents set status = 'scanning' where id = '…'`) и се връща после.

## Staging

Staging е в Render и се описва от `render.yaml` (Render Blueprint):

- web: https://invoicely-staging-web.onrender.com (static site през CDN на Render; „staging“ в адреса показва, че е тестова среда);
- api: https://invoicely-api-maco.onrender.com (web service от `Dockerfile`, Франкфурт, план `free`), `GET /health`.

Всяко сливане в `main` деплойва двете услуги само. Web взима адреса на api от `VITE_API_URL`, а api приема заявки
(CORS) само от `WEB_ORIGIN`; и двете са в `render.yaml`. На план `free` api заспива след 15 минути без заявки и
първата заявка след това чака около минута.

Тайните не са в `render.yaml` (`sync: false`) и се слагат на ръка в Render:

| Тайна | Услуга | Откъде |
| -- | -- | -- |
| `VITE_SUPABASE_URL` | web | Supabase, staging проектът, Project Settings → API: адресът на проекта |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | web | Supabase, staging проектът, Project Settings → API Keys: публичният (publishable) ключ |
| `SUPABASE_URL` | api | същият адрес на проекта; с него api проверява токена от входа (JWKS) |
| `MIGRATIONS_DATABASE_URL` | api | адресът на базата за ролята `app_owner` (миграциите при старта на api) |
| `DATABASE_URL` | api | адресът на базата за ролята `app_api` (заявките, под RLS) |
| `SUPABASE_SECRET_KEY` | api | Supabase, staging проектът, Project Settings → API Keys: тайният (secret) ключ; с него api подписва адресите на файловете в Storage. Никога в web |
| `ANTHROPIC_API_KEY` | api | Claude Console, API Keys: ключът за Claude API; с него AI сканира качения разход. Никога в web и никога в лог |

Сканирането на разход пита Claude с модела от `ANTHROPIC_MODEL` (в `render.yaml`; без променливата е моделът по подразбиране от `apps/api/src/common/config/config.ts`). Без
`ANTHROPIC_API_KEY` api работи: разходът се качва и чака потвърждение празен, с бележката „Сканирането не е включено.
Попълни разхода на ръка.“. В лога за всяко сканиране има само модела, версията на подсказката и броя токени
(`expense.scan-usage`), никога съдържание на документ.

Двата адреса на базата са през session pooler-а на Supabase (порт 5432, никога transaction pooler-а на 6543):
`postgresql://<роля>.<project ref>:<парола>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres`. Паролите са само в
Render.

С началната миграция базата на staging се пресъздава по същия начин като локалната (данните на staging са тестови):
схемите `app`, `pgboss` и `drizzle` се трият, ролите остават, следващият деплой пуска началната миграция, после
`pnpm seed:staging`. В Supabase `postgres` не е superuser и има само ADMIN върху `app_owner`, собственика на схемите,
затова SQL-ът (като `postgres`, напр. в SQL Editor) за момент си дава правото да стане `app_owner` и после го маха:

```sql
begin;
grant app_owner to postgres with set true;
set local role app_owner;
drop schema if exists app, pgboss, drizzle cascade;
reset role;
commit;
revoke app_owner from postgres granted by postgres;
```

После деплоят се пуска отново (Render, „Manual Deploy“), ако последният е спрял на старата база.

`pnpm seed:staging` зарежда света от прототипите на „Вход, фирми и достъп“, на „Фактура за продажба“ (документите за
продажба на „Фючър Екс ЕООД“) и на „Разход от сканирана фактура“ (разходите ѝ), като минава през продукта; повторното
пускане не сменя нищо. Разходите се качват от файловете в `apps/api/fixtures/documents/samples/futurex/` (прави ги същият
генератор, от `apps/api/scripts/samples/futurex.ts`; получателят в тях е „Фючър Екс“, за да могат да се потвърдят) и
искат файловете на api да работят (`SUPABASE_SECRET_KEY`). Seed-ът изчаква сканирането и после сам попълва формата по
файла, така че разходите излизат еднакви с истинския модел и без ключ за AI. Кои хора, с кои имейли и фирми, и какво иска от средата (също към локален стек) пише в началото
на `tools/staging/seed.mjs`.

Курсовете на ЕЦБ api зарежда сам в таблицата `app.fx_rates`, от 1.12.2024 нататък (за разходите от 2025 г., ADR-0006); таблица, която започва по-късно, се допълва при първото зареждане: задачата `fx.rates` тръгва при първия
вход за деня и в работни дни в 17:30, и всеки път взима всички дни след последния, който таблицата има, така че api,
който е спал, наваксва. Документ в чужда валута, чиято дата още не е покрита, изчаква същото зареждане. Seed-ът не пише
курсове.

Файловете (PDF-ите на издадените документи, качените файлове на разходите и изображенията на страниците им) са в частната кофа `company-files` на Supabase Storage, която api създава
при старт, и се свалят с подписан адрес за 5 минути. Без `SUPABASE_SECRET_KEY` api работи, но записът и свалянето на
файл връщат 503 `STORAGE_NOT_CONFIGURED`, така че без него не се качва и разход. Локално файловете може да са в папка: `FILES_DRIVER=local` и
`FILES_LOCAL_DIR=<папка>`.

В Supabase Auth на staging проекта: „Confirm email“ е включено, защото поканата се приема само с вход със същия,
потвърден имейл, а „Site URL“ е адресът на web, защото писмото води към `/login?redirect=/invitations/…`. Ако писмото
за потвърждение не стига, това е настройката за SMTP в Supabase, не код.
