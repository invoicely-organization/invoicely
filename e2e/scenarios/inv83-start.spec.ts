// INV-83 "Фирмата тръгва от датата на старт: периоди и сметкоплан": one test per criterion (К1–К15) against the local
// stack (the api and web of the PR, Supabase Auth, the database). К16 is the scenarios S-07
// (s07-start.spec.ts), S-05 step 5 (s05-namiram-firma.inv-83.spec.ts) and S-06 step 3 (s06-chuzhda-kantora.inv-83.spec.ts).
// The rules as pure functions are in packages/domain/src/calendar/company-start.test.ts. The contract these tests assume
// is at the top of e2e/support/periods.ts and e2e/support/companies.ts.
// "днес" is fixed: the stack starts at 30.11.2026, 10:00 Sofia time (e2e/support/clock.ts); К1 moves the clock (@clock).
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, repoRoot, web } from '../support/env';
import { inTx, query, type PgClient } from '../support/db';
import { DEFAULT_NOW } from '../support/clock';
import { accessToken } from '../support/registration';
import type { LoginCredentials } from '../support/kantora';
import {
  addColleague, box, C, call, CARD_URL, companiesOf, companyIdFromUrl, createCompany, EIK, field, FIRMA_A, FIRMA_B,
  findEik, openAddCompany, postCompany, saveButton, typeDate, type Answer,
} from '../support/companies';
import {
  accountRow, chartOf, chartPath, corrections, expectedPeriods, expectStackToday, fiscalYearsOf, KINDS, monthRow,
  monthsBetween, monthShown, openSection, P, periodsOf, periodsPath, templateRows,
} from '../support/periods';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };
const LABEL = { accounting: P.accounting, vat: P.vat } as Record<string, string>;

async function enter(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

async function maria(kantora: (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string }>) {
  const k = await kantora(MARIA);
  return { ...k, token: await accessToken(k.email, k.password) };
}

async function patchStartDate(token: string, id: string, startDate: string, version?: number): Promise<Answer> {
  const v = version ?? field<number>(await call(token, 'GET', `/companies/${id}`), 'version');
  return call(token, 'PATCH', `/companies/${id}`, { startDate, version: v });
}

async function allChartItems(token: string, id: string): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i += 1) {
    const r = await call(token, 'GET', `/companies/${id}/chart-accounts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    expect(r.status).toBe(200);
    const body = r.body as { items?: Record<string, unknown>[]; nextCursor?: string | null };
    items.push(...(body.items ?? []));
    if (!body.nextCursor) return items;
    cursor = body.nextCursor;
  }
  throw new Error('GET chart-accounts gave more than 50 pages');
}

function refused(r: Answer): void {
  expect([400, 422]).toContain(r.status); // ADR-002 §8: 400 invalid input, 422 business rule
}

test('К1: at 00:30 Sofia time on 01.12.2026 (30.11.2026, 22:30 UTC) "Дата на старт" of "Добави фирма" is 01.12.2026', { tag: '@clock' }, async ({ page, kantora, clock }) => {
  const m = await kantora(MARIA);
  try {
    await clock.set(new Date('2026-11-30T22:30:00.000Z')); // К1: "30.11.2026, 22:30 UTC"
    await enter(page, m);
    await openAddCompany(page);
    await findEik(page, EIK.firmaD); // INV-210: "Дата на старт" is on the step "Данни", after "Намери"
    await expect(box(page, C.startDate)).toHaveValue('01.12.2026'); // К1
  } finally {
    await clock.set(new Date(DEFAULT_NOW));
  }
});

test('К2: a company with start 01.09.2026 (today 30.11.2026) has 09.2026, 10.2026, 11.2026 and 12.2026, each "Счетоводство" and "ДДС", all "отворен"', async ({ page, kantora }) => {
  await expectStackToday();
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A); // FIRMA_A.startDate 2026-09-01
  const months = ['2026-09', '2026-10', '2026-11', '2026-12']; // К2

  const rows = await periodsOf(id);
  expect(rows.map((r) => ({ kind: r.kind, period: r.period }))).toEqual(expectedPeriods(months)); // К2: one per kind and month
  for (const r of rows) expect(r.lockedAt).toBeNull(); // К2: "всички „отворен“"

  const api = await call(m.token, 'GET', `/companies/${id}/periods`);
  expect(api.status).toBe(200);
  const items = ((api.body as { items?: { kind: string; period: string; lockedAt?: string | null }[] }).items ?? []);
  expect(items.map((i) => `${i.kind} ${i.period}`).sort()).toEqual(expectedPeriods(months).map((p) => `${p.kind} ${p.period}`).sort()); // К2
  for (const i of items) expect(i.lockedAt ?? null).toBeNull(); // К2

  await enter(page, m);
  await page.goto(web(`/c/${id}`));
  await openSection(page, P.periods);
  for (const ym of months) {
    for (const kind of KINDS) await expect(monthRow(page, ym, LABEL[kind] ?? kind)).toBeVisible(); // К2
  }
  await expect(monthShown(page, '2026-08')).toHaveCount(0); // К2: from the start month
  await expect(monthShown(page, '2027-01')).toHaveCount(0); // К2: up to the month after the current
  await expect(page.getByText(P.locked)).toHaveCount(0); // К2: "всички „отворен“"
});

test('К3: without "Регистрирана на" and start 01.09.2026 the fiscal year is 2026, from 01.01.2026 to 31.12.2026', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A); // no registeredOn, start 2026-09-01
  expect(await fiscalYearsOf(id)).toEqual([{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' }]); // К3; ADR-003 §3 status open

  await enter(page, m);
  await page.goto(web(periodsPath(id)));
  await expect(page.getByText('01.01.2026').first()).toBeVisible(); // К3
  await expect(page.getByText('31.12.2026').first()).toBeVisible(); // К3
  await expect(page.getByText(/(^|\D)2026(\D|$)/).first()).toBeVisible(); // К3: "финансовата година е 2026"
});

test('К4: "Регистрирана на" 15.03.2026 with start 15.03.2026 gives the year from 15.03.2026 to 31.12.2026 and 03.2026 first; registered 10.05.2025 with start 01.09.2026 gives the year from 01.01.2026', async ({ page, kantora }) => {
  await expectStackToday();
  const m = await maria(kantora);
  await enter(page, m);
  await openAddCompany(page);
  await findEik(page, EIK.firmaD); // the fake VIES has no data: by hand, on the step "Данни" (INV-210)
  await box(page, C.name).fill('Фирма Д ООД');
  await typeDate(page, C.startDate, '15.03.2026'); // К4
  await typeDate(page, P.registeredOn, '15.03.2026'); // К4
  await saveButton(page).click();
  await expect(page).toHaveURL(CARD_URL);
  const id = companyIdFromUrl(page.url());

  expect(await fiscalYearsOf(id)).toEqual([{ year: 2026, startDate: '2026-03-15', endDate: '2026-12-31', status: 'open' }]); // К4
  const months = (await periodsOf(id)).map((r) => r.period);
  expect(months[0]).toBe('2026-03'); // К4: "първият месец е 03.2026"
  expect([...new Set(months)]).toEqual(monthsBetween('2026-03', '2026-12')); // "до месеца след текущия"
  expect(field<string>(await call(m.token, 'GET', `/companies/${id}`), 'registeredOn')).toBe('2026-03-15');

  await openSection(page, P.periods);
  await expect(page.getByText('15.03.2026').first()).toBeVisible(); // К4 (staging step 2)
  await expect(page.getByText('31.12.2026').first()).toBeVisible();
  await expect(monthRow(page, '2026-03', P.accounting)).toBeVisible(); // К4: "първият месец е март"
  await expect(monthShown(page, '2026-02')).toHaveCount(0);

  const old = await createCompany(m.token, m.workspaceId, { ...FIRMA_B, startDate: '2026-09-01', registeredOn: '2025-05-10' } as typeof FIRMA_B);
  expect(await fiscalYearsOf(old)).toEqual([{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' }]); // К4: "годината е от 01.01.2026"
});

test('К5: a new company has the accounts of the template with code, name, kind and code by НАП; 503 "Разплащателна сметка в основна валута", активна', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);
  const template = templateRows(); // packages/db/reference/chart_templates.csv (INV-77, INV-79)
  expect(template.length).toBe(217); // chart_templates.check.md "Проверени: 217"

  const chart = await chartOf(id);
  expect(chart).toEqual(
    template
      .map((t) => ({ code: t.code, name: t.name, accountType: t.account_type, napAccountCode: t.nap_account_code }))
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)),
  ); // К5: "сметките от образеца с код, име, вид и код по НАП"

  const items = await allChartItems(m.token, id);
  expect(items.map((i) => i['code']).sort()).toEqual(template.map((t) => t.code).sort()); // К5
  expect(items.find((i) => i['code'] === '503')).toMatchObject({
    code: '503', name: 'Разплащателна сметка в основна валута', accountType: 'active', napAccountCode: '503',
  }); // К5 example; csv row 503

  await enter(page, m);
  await page.goto(web(`/c/${id}`));
  await openSection(page, P.chart);
  const row503 = accountRow(page, '503', 'Разплащателна сметка в основна валута');
  await expect(row503).toBeVisible(); // К5
  await expect(row503).toContainText(P.kind.active ?? 'активна'); // К5: "активна"
  const row601 = accountRow(page, '601', 'Разходи за материали');
  await expect(row601).toContainText('60105'); // csv row 601: code by НАП 60105
  await expect(accountRow(page, '456', 'Разчети за акцизи')).toContainText(P.kind.bifunctional ?? 'двойна'); // csv row 456
});

test('К6: every correction of chart_templates.check.md (INV-79) is in the chart of a new company with the corrected code by НАП and kind', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);
  const fixes = corrections();
  expect(fixes.length).toBe(7); // check.md "Поправени: 7"
  const byCode = new Map(templateRows().map((t) => [t.code, t]));
  const chart = new Map((await chartOf(id)).map((a) => [a.code, a]));
  for (const f of fixes) {
    expect(f.field).toBe('nap_account_code');
    const a = chart.get(f.code);
    expect(a?.napAccountCode, `account ${f.code}`).toBe(f.became); // К6: "с поправения код по НАП"
    expect(a?.accountType, `account ${f.code}`).toBe(byCode.get(f.code)?.account_type); // К6: "и вид" (the corrected csv)
  }

  await enter(page, m);
  await page.goto(web(chartPath(id)));
  const row457 = accountRow(page, '457', 'Разчети с митници');
  await expect(row457).toBeVisible(); // check.md: 457 458 -> 457
  await expect(row457).toContainText(P.kind.bifunctional ?? 'двойна'); // csv row 457
  await expect(row457).not.toContainText('458'); // the old code is gone
  const row221 = accountRow(page, '221', 'Инвестиции в дъщерни предприятия');
  await expect(row221).not.toContainText('222'); // check.md: 221 222 -> 221
});

test('К7: changing the start date on the card from 01.09.2026 to 01.07.2026 starts the months at 07.2026, makes the year again and writes the old and new date in the audit; 01.10.2026 removes 09.2026', async ({ page, kantora }) => {
  await expectStackToday();
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A); // start 2026-09-01
  await enter(page, m);
  await page.goto(web(`/c/${id}`));
  await expect(box(page, C.startDate)).toHaveValue('01.09.2026');

  await typeDate(page, C.startDate, '01.07.2026'); // К7
  await saveButton(page).click();
  await expect.poll(async () => field<string>(await call(m.token, 'GET', `/companies/${id}`), 'startDate')).toBe('2026-07-01');
  expect((await periodsOf(id)).map((r) => ({ kind: r.kind, period: r.period }))).toEqual(expectedPeriods(monthsBetween('2026-07', '2026-12'))); // К7; ADR-005 §1 example
  expect(await fiscalYearsOf(id)).toEqual([{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', status: 'open' }]); // К7: the year made again
  const audit = await query<{ changes: Record<string, unknown> }>(
    `select changes from app.audit_log where table_name = 'companies' and row_id = $1 and action = 'update' and changes ? 'start_date'`,
    [id],
  );
  expect(audit.map((a) => a.changes['start_date'])).toEqual([['2026-09-01', '2026-07-01']]); // К7: "запис със старата и новата дата"

  await openSection(page, P.periods);
  await expect(monthRow(page, '2026-07', P.accounting)).toBeVisible(); // К7: "месеците започват от 07.2026"
  await expect(monthShown(page, '2026-06')).toHaveCount(0);

  await page.goto(web(`/c/${id}`));
  await typeDate(page, C.startDate, '01.10.2026'); // К7
  await saveButton(page).click();
  await expect.poll(async () => field<string>(await call(m.token, 'GET', `/companies/${id}`), 'startDate')).toBe('2026-10-01');
  expect((await periodsOf(id)).map((r) => ({ kind: r.kind, period: r.period }))).toEqual(expectedPeriods(['2026-10', '2026-11', '2026-12'])); // К7
  await page.goto(web(periodsPath(id)));
  await expect(monthRow(page, '2026-10', P.vat)).toBeVisible();
  await expect(monthShown(page, '2026-09')).toHaveCount(0); // К7: "месецът 09.2026 изчезва"
  await expect(monthShown(page, '2026-07')).toHaveCount(0);
});

test('К8: a company with records shows "Дата на старт" read-only with "Фирмата има записи. Датата на старт е заключена."; a company without records is not locked', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);
  expect(field<boolean>(await call(m.token, 'GET', `/companies/${id}`), 'startDateLocked')).toBe(false); // M1: no records

  // The made-up record of the Agent notes: the api answers as for a company with records (startDateLocked: true).
  await page.route(`**/api/v1/companies/${id}`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    const body = (await res.json()) as Record<string, unknown>;
    await route.fulfill({ response: res, json: { ...body, startDateLocked: true } });
  });
  await enter(page, m);
  await page.goto(web(`/c/${id}`));
  await expect(page.getByText(P.lockedNote, { exact: true })).toBeVisible(); // К8
  const f = box(page, C.startDate);
  if ((await f.count()) > 0) await expect(f.first()).not.toBeEditable(); // К8: "само за четене"
  await expect(page.getByText('01.09.2026').or(f).first()).toBeVisible(); // the date is still shown
});

// К8, the api half: with records PATCH of the start date returns 422 START_DATE_LOCKED (ADR-002 §9, ADR-005 §1). M1 has
// no table of records yet (documents, journal_entries, settlements come in M2 and M3), so no made-up record can be put in
// the database; the rule is tested in packages/domain/src/calendar/company-start.test.ts ('К8: ... START_DATE_LOCKED').
test.fixme('К8: PATCH of the start date of a company with a document, journal entry or settlement returns 422 START_DATE_LOCKED', async () => {
  // Written when the first table of records exists: insert a made-up document, PATCH startDate, expect 422 START_DATE_LOCKED.
});

test('К9: 31.11.2026 shows "Невалидна дата", 01.01.2027 (on 30.11.2026) and 01.12.2025 show their limits, and "Запиши" is not active in all three', async ({ page, kantora }) => {
  await expectStackToday();
  const m = await maria(kantora);
  await enter(page, m);
  await openAddCompany(page);
  await findEik(page, EIK.firmaD); // the step "Данни" of INV-210
  await box(page, C.name).fill('Фирма Д ООД');
  for (const [date, text] of [
    ['31.11.2026', P.invalidDate],
    ['01.01.2027', P.tooLate],
    ['01.12.2025', P.tooEarly],
  ] as const) {
    await typeDate(page, C.startDate, date); // К9
    await expect(page.getByText(text, { exact: true })).toBeVisible(); // К9
    await expect(saveButton(page)).toBeDisabled(); // К9: "„Запиши“ не е активен"
  }
  for (const startDate of ['2026-11-31', '2027-01-01', '2025-12-01']) {
    refused(await postCompany(m.token, m.workspaceId, { ...FIRMA_A, startDate })); // the api refuses them too
  }
  expect(await companiesOf(m.workspaceId)).toHaveLength(0);
});

test('К10: "Регистрирана на" after the start date shows "Не може да е след датата на старт" and nothing is saved', async ({ page, kantora }) => {
  const m = await maria(kantora);
  let posts = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(`/workspaces/${m.workspaceId}/companies`)) posts += 1;
  });
  await enter(page, m);
  await openAddCompany(page);
  await findEik(page, EIK.firmaD); // the step "Данни" of INV-210
  await box(page, C.name).fill('Фирма Д ООД');
  await typeDate(page, C.startDate, '01.09.2026'); // S-07 step 3
  await typeDate(page, P.registeredOn, '15.09.2026');
  await expect(page.getByText(P.registeredAfter, { exact: true })).toBeVisible(); // К10
  if (await saveButton(page).isEnabled()) await saveButton(page).click();
  await page.waitForTimeout(500);
  expect(posts).toBe(0); // К10: "нищо не се записва"
  refused(await postCompany(m.token, m.workspaceId, { ...FIRMA_A, startDate: '2026-09-01', registeredOn: '2026-09-15' } as typeof FIRMA_A));
  expect(await companiesOf(m.workspaceId)).toHaveLength(0); // К10
});

test('К11: when making the chart, the months or the year fails, the company is not created; no company in the database lacks months, year or chart', async ({ kantora }) => {
  const m = await maria(kantora);
  for (const table of ['chart_accounts', 'periods', 'fiscal_years']) {
    const tag = randomBytes(4).toString('hex');
    const name = `Фирма Срив ${tag} ЕООД`;
    const fn = `app.inv83_k11_fail_${tag}`;
    // A made-up failure only for this company (by its unique name), so other tests running meanwhile are not touched.
    await inTx(async (c) => {
      await c.query(`create function ${fn}() returns trigger language plpgsql security definer as $f$
        begin
          if exists (select 1 from app.companies x where x.id = new.company_id and x.name = '${name}') then
            raise exception 'INV-83 К11: made-up failure in ${table}';
          end if;
          return new;
        end $f$`);
      await c.query(`create trigger inv83_k11_fail_${tag} before insert on app.${table} for each row execute function ${fn}()`);
    });
    try {
      const r = await postCompany(m.token, m.workspaceId, { ...FIRMA_A, name });
      expect(r.status, `failure in ${table}`).toBeGreaterThanOrEqual(500); // the company is not created
      expect((await companiesOf(m.workspaceId)).filter((c) => c.name === name), `failure in ${table}`).toHaveLength(0); // К11
    } finally {
      await inTx(async (c) => {
        await c.query(`drop trigger if exists inv83_k11_fail_${tag} on app.${table}`);
        await c.query(`drop function if exists ${fn}()`);
      });
    }
  }
  expect(await companiesOf(m.workspaceId)).toHaveLength(0);
  const ok = await createCompany(m.token, m.workspaceId, FIRMA_A); // without the failure it is created
  expect((await periodsOf(ok)).length).toBeGreaterThan(0);

  const orphans = await query<{ id: string }>(
    `select c.id::text as id from app.companies c
      where not exists (select 1 from app.periods p where p.company_id = c.id)
         or not exists (select 1 from app.fiscal_years f where f.company_id = c.id)
         or not exists (select 1 from app.chart_accounts a where a.company_id = c.id)`,
  );
  expect(orphans).toEqual([]); // К11: "Фирма без месеци, година и сметкоплан в базата няма"
});

test('К12: the start date changed twice fast or by two people at once leaves exactly one row per company, kind and month and one year', async ({ kantora }) => {
  await expectStackToday();
  const m = await maria(kantora);
  const georgi = await addColleague({ ...m, fullName: 'Мария Тестова', workspaceName: 'Кантора А' }, 'Георги Тестов', 'georgi');
  const gToken = await accessToken(georgi.email, georgi.password);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);

  // Two people at once, each with the version they saw.
  const v1 = field<number>(await call(m.token, 'GET', `/companies/${id}`), 'version');
  const both = await Promise.all([patchStartDate(m.token, id, '2026-07-01', v1), patchStartDate(gToken, id, '2026-10-01', v1)]);
  for (const r of both) expect([200, 409]).toContain(r.status);
  expect(both.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);

  // Twice fast, one after the other.
  const a = await patchStartDate(m.token, id, '2026-08-01');
  expect(a.status).toBe(200);
  const fast = await Promise.all([
    patchStartDate(m.token, id, '2026-09-01', field<number>(a, 'version')),
    patchStartDate(m.token, id, '2026-11-01', field<number>(a, 'version')),
  ]);
  for (const r of fast) expect([200, 409]).toContain(r.status);

  const start = field<string>(await call(m.token, 'GET', `/companies/${id}`), 'startDate') ?? '';
  const rows = await periodsOf(id);
  const keys = rows.map((r) => `${r.kind} ${r.period}`);
  expect(new Set(keys).size).toBe(keys.length); // К12: "точно един ред" for company, kind and month
  expect(rows.map((r) => ({ kind: r.kind, period: r.period }))).toEqual(expectedPeriods(monthsBetween(start.slice(0, 7), '2026-12'))); // the months of the saved start
  expect(await fiscalYearsOf(id)).toHaveLength(1); // К12: "годината е една"

  // The database itself refuses a second row (ADR-003 §18: UNIQUE (company_id, kind, period)).
  let code: string | undefined;
  try {
    await inTx(async (c: PgClient) => {
      await c.query('create temp table inv83_dup on commit drop as select * from app.periods where company_id = $1 limit 1', [id]);
      await c.query('update inv83_dup set id = gen_random_uuid()');
      await c.query('insert into app.periods select * from inv83_dup');
    });
  } catch (error) {
    code = (error as { code?: string }).code;
  }
  expect(code).toBe('23505'); // unique_violation
});

class Rollback extends Error {}

test('К13: the migration gives companies made before this task (Фирма А, Фирма Б) months from their start date, a fiscal year and the chart; a second run duplicates nothing', async ({ kantora }) => {
  const m = await kantora(MARIA);
  const dir = join(repoRoot(), 'packages/db/migrations');
  const sqlOf = (f: string) => readFileSync(join(dir, f), 'utf8');
  const backfill = readdirSync(dir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && Number(f.slice(0, 4)) > 8) // after 0008, the last migration of INV-82
    .sort()
    .filter((f) => /insert\s+into\s+"?app"?\s*\.\s*"?periods"?/i.test(sqlOf(f)) && /"?app"?\s*\.\s*"?companies"?/i.test(sqlOf(f)));
  expect(backfill.length, 'a migration that fills app.periods for the existing companies').toBeGreaterThan(0);
  const template = templateRows();

  const snapshot = async (c: PgClient, ids: string[]) => ({
    periods: (await c.query<{ company: string; kind: string; period: string; lockedAt: string | null }>(
      `select company_id::text as company, kind, period, locked_at::text as "lockedAt" from app.periods
        where company_id = any($1::uuid[]) order by company, period, kind`, [ids])).rows,
    years: (await c.query<{ company: string; year: number; startDate: string; endDate: string }>(
      `select company_id::text as company, year::int as year, start_date::text as "startDate", end_date::text as "endDate"
         from app.fiscal_years where company_id = any($1::uuid[]) order by company, year`, [ids])).rows,
    chart: (await c.query<{ company: string; code: string; name: string; accountType: string; nap: string }>(
      `select company_id::text as company, code, name, account_type as "accountType", nap_account_code as nap
         from app.chart_accounts where company_id = any($1::uuid[]) order by company, code`, [ids])).rows,
  });

  try {
    await inTx(async (c) => {
      // Фирма А ЕООД (start 01.09.2026) and Фирма Б ООД (start 01.11.2026) as INV-82 made them: no months, year or chart.
      const legacy = async (eik: string, name: string, start: string) =>
        (await c.query<{ id: string }>(
          'insert into app.companies (id, created_by, workspace_id, eik, name, start_date) values (app.uuid_v7(), $1, $2, $3, $4, $5) returning id::text as id',
          [m.userId, m.workspaceId, eik, name, start],
        )).rows[0]?.id ?? '';
      const a = await legacy(EIK.firmaA, 'Фирма А ЕООД', '2026-09-01'); // doc "Данните": seed "Тестова кантора"
      const b = await legacy(EIK.firmaB, 'Фирма Б ООД', '2026-11-01');
      const run = async () => {
        for (const f of backfill) {
          for (const stmt of sqlOf(f).split('--> statement-breakpoint')) if (stmt.trim() !== '') await c.query(stmt);
        }
      };
      await run();
      const first = await snapshot(c, [a, b]);
      for (const [id, startMonth] of [[a, '2026-09'], [b, '2026-11']] as const) {
        const ps = first.periods.filter((p) => p.company === id);
        const months = [...new Set(ps.map((p) => p.period))];
        expect(months[0], `first month of ${id}`).toBe(startMonth); // К13: "месеци от своята дата на старт"
        expect(months.at(-1) ?? '').toMatch(/^\d{4}-\d{2}$/);
        expect((months.at(-1) ?? '') >= '2026-12').toBe(true); // up to the month after the current (the database's today)
        expect(months).toEqual(monthsBetween(startMonth, months.at(-1) ?? '')); // no gap
        expect(ps.map((p) => `${p.kind} ${p.period}`)).toEqual(expectedPeriods(months).map((p) => `${p.kind} ${p.period}`));
        for (const p of ps) expect(p.lockedAt).toBeNull();
        expect(first.years.filter((y) => y.company === id).map(({ year, startDate, endDate }) => ({ year, startDate, endDate })))
          .toEqual([{ year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }]); // К13: "финансова година" (no registered_on)
        const chart = first.chart.filter((x) => x.company === id);
        expect(chart.map((x) => [x.code, x.name, x.accountType, x.nap]).sort()).toEqual(
          template.map((t) => [t.code, t.name, t.account_type, t.nap_account_code]).sort(),
        ); // К13: "сметкоплан"
      }
      await run(); // К13: "Второ пускане"
      expect(await snapshot(c, [a, b])).toEqual(first); // К13: "не дублира нищо"
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
});

test('К14: „Сметкоплан“ has no buttons to add, change, hide or archive, and the api has no route that writes the chart', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);
  await enter(page, m);
  await page.goto(web(`/c/${id}`));
  await openSection(page, P.chart);
  await expect(accountRow(page, '503', 'Разплащателна сметка в основна валута')).toBeVisible();
  const writes = /(добави (под)?сметка|добави подсметка|промени|редактирай|скрий|архив|изтрий|нова сметка)/i;
  await expect(page.getByRole('button', { name: writes })).toHaveCount(0); // К14
  await expect(page.getByRole('link', { name: writes })).toHaveCount(0); // К14

  const chartRoute = `/companies/${id}/chart-accounts`;
  expect((await call(m.token, 'GET', chartRoute)).status).toBe(200);
  // One account of the chart by its id (a made-up one): the routes a write would have (INV-91: never a bare
  // account id in the code).
  const oneAccount = [chartRoute, randomUUID()].join('/');
  for (const [method, path] of [
    ['POST', chartRoute],
    ['PUT', chartRoute],
    ['PATCH', chartRoute],
    ['DELETE', chartRoute],
    ['PUT', oneAccount],
    ['PATCH', oneAccount],
    ['DELETE', oneAccount],
    ['POST', `${oneAccount}/archive`],
  ] as const) {
    const r = await call(m.token, method, path, method === 'DELETE' ? undefined : { code: '503.9', name: 'Тестова', version: 1 }, { 'Idempotency-Key': randomUUID() });
    expect([404, 405], `${method} ${path}`).toContain(r.status); // К14: "API-то няма маршрут за запис в сметкоплана"
  }
  expect((await chartOf(id)).length).toBe(217);
});

test('К15: a user of another workspace sees "Нямаш достъп до тази фирма" in „Периоди“ and „Сметкоплан“, and the two GET routes return 403', async ({ page, kantora }) => {
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_A);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  expect((await call(ivanToken, 'GET', `/companies/${id}/periods`)).status).toBe(403); // К15
  expect((await call(ivanToken, 'GET', `/companies/${id}/chart-accounts`)).status).toBe(403); // К15
  expect((await call(m.token, 'GET', `/companies/${id}/periods`)).status).toBe(200); // the owner of the data still reads them

  await enter(page, ivan);
  for (const path of [periodsPath(id), chartPath(id)]) {
    await page.goto(web(path));
    await expect(page.getByText(C.noAccess, { exact: true })).toBeVisible(); // К15
    await expect(page.getByText('Фирма А ЕООД')).toHaveCount(0);
    await expect(page.getByText('Разплащателна сметка в основна валута')).toHaveCount(0);
    await expect(page.getByText(P.open, { exact: true })).toHaveCount(0);
  }
});
