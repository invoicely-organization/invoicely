// INV-221 "Сървър: без чакане, докато работиш, дневно опресняване при първото влизане и една обиколка до базата за
// достъпа": the criteria against the local stack. К5, К11, К13 and К23–К25 need an api and a database of their own
// (e2e/server-daily.test.mjs); К2 and К3 are the timer of the web (apps/web, keep-api-awake.test.tsx); К12, К18 and К19
// are in apps/api (daily-work.test.ts, company-access.test.ts); К21 and К22 in e2e/skeleton.test.mjs.
import { randomUUID } from 'node:crypto';
import { expect, test } from '../support/test';
import { apiUrl, isLocal, web } from '../support/env';
import { query } from '../support/db';
import { accessToken, api } from '../support/registration';
import type { Kantora, KantoraOptions } from '../support/kantora';
import { addColleague, call, createCompany, errorCode, field, FIRMA_A, FIRMA_B, FIRMA_V } from '../support/companies';
import { DEFAULT_NOW, sofia } from '../support/clock';
import { getState, refreshJobCount } from '../support/deadlines';
import { dashboard, seedFast, testEik, waitDashboard } from '../support/dashboard';
import { bankAccountsOf, bankAccountsPath, IBAN, listBankAccounts, postBankAccount } from '../support/bank-accounts';
import { checkVies, createCounterparty, KUNDE, loggableCompanyOwner, VAT, viesChecksOf } from '../support/counterparties';
import { tokenFor } from '../support/team';

test.skip(!isLocal, 'local stack only');

type KantoraFixture = (options?: KantoraOptions) => Promise<Kantora>;

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };
const NO_ACCESS = { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' }; // noCompanyAccess, the body of today
const HEALTH = () => `${apiUrl()}/health`;
const MINUTE = 60_000;

async function withCompany(kantora: KantoraFixture, who: KantoraOptions = MARIA) {
  const k = await kantora(who);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  return { ...k, token, companyId };
}

function errorOf(a: { body: unknown }): { code?: string; message?: string } {
  return (a.body as { error?: { code?: string; message?: string } } | null)?.error ?? {};
}

// The refresh of the company is over: it has a time and none is queued or running.
async function refreshed(token: string, companyId: string): Promise<string> {
  let at = '';
  await expect
    .poll(async () => {
      const s = await getState(token, companyId);
      at = field<string | null>(s, 'refreshedAt') ?? '';
      return at !== '' && field<string | null>(s, 'refreshJobId') === null;
    }, { timeout: 60_000 })
    .toBe(true);
  return at;
}

async function dbNow(): Promise<string> {
  return (await query<{ now: string }>('select now()::text as now'))[0]?.now ?? '-infinity';
}

// The refreshes of a company that wait or run at this moment (the rule "една на фирма" of `operations`).
async function activeRefreshes(companyId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    "select count(*)::int as n from app.operations where company_id = $1 and kind = 'tasks.refresh' and status in ('queued', 'running')",
    [companyId],
  );
  return rows[0]?.n ?? 0;
}

// No check and no refresh of these companies still waits or runs: one that ran after the clock moved would refresh its
// company on the new day, and the first GET /me of that day would find nothing to do.
async function queuesEmpty(companyIds: readonly string[]): Promise<void> {
  await expect
    .poll(
      async () =>
        (
          await query<{ n: number }>(
            `select count(*)::int as n from pgboss.job
              where name in ('checks.run', 'tasks.refresh') and state in ('created', 'retry', 'active') and data->>'companyId' = any($1::text[])`,
            [companyIds],
          )
        )[0]?.n ?? -1,
      { timeout: 60_000 },
    )
    .toBe(0);
}

test('К1: opening the site without a login sends GET /health to the api before the file of the app has run', async ({ page }) => {
  // The file of the app never arrives: what is sent comes from index.html alone.
  await page.route('**/assets/**', (route) => route.abort());
  const woke = page.waitForRequest((r) => r.method() === 'GET' && r.url() === HEALTH());
  await page.goto(web('/'));
  await woke; // К1
});

test('К4: on the screen „Вход“ no GET /health is sent by the clock in 25 minutes; only the one of the opening', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url() === HEALTH()) sent.push(r.method());
  });
  await page.goto(web('/'));
  await expect(page.getByRole('button', { name: 'Вход' })).toBeVisible();
  await page.clock.runFor(25 * MINUTE);
  await page.waitForTimeout(500);
  expect(sent).toEqual(['GET']); // К4: "тръгва само тази от К1"
});

test('К2 on the site: logged in with the tab visible, 25 minutes without a click send at least 2 GET /health', async ({ page, account }) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.url() === HEALTH()) sent.push(r.method());
  });
  await page.goto(web('/'));
  await page.getByLabel('Имейл').fill(account.email);
  await page.getByLabel('Парола').fill(account.password);
  await page.getByRole('button', { name: 'Вход' }).click();
  await expect(page.getByRole('button', { name: 'Вход' })).toBeHidden();
  const before = sent.length;
  await page.clock.runFor(25 * MINUTE);
  await expect.poll(() => sent.length - before).toBeGreaterThanOrEqual(2); // К2
});

test('К6, К7, К8, К9, К10, К14: the first GET /me of the day of a workspace queues one tasks.refresh per company of that workspace only; later ones the same day queue none; the next day again, at most one per company at a time; the dashboard then shows the deadlines for today', { tag: '@clock' }, async ({ kantora, clock }) => {
  test.setTimeout(240_000);
  try {
    // "Фирмите са опреснявани последно на 29.11.2026": they are made and refreshed on that day.
    await clock.set(sofia('2026-11-29T10:00'));
    const a = await kantora(MARIA);
    const tokenA = await accessToken(a.email, a.password);
    const a1 = await createCompany(tokenA, a.workspaceId, { ...FIRMA_A, startDate: '2026-11-01' });
    const a2 = await createCompany(tokenA, a.workspaceId, FIRMA_B);
    const b = await kantora(IVAN);
    const tokenB = await accessToken(b.email, b.password);
    const b1 = await createCompany(tokenB, b.workspaceId, FIRMA_V);
    for (const [token, id] of [[tokenA, a1], [tokenA, a2], [tokenB, b1]] as const) await refreshed(token, id);
    const meBefore = await api(tokenA, 'GET', '/me');
    expect(meBefore.status).toBe(200);
    const all = [a1, a2, b1];
    await queuesEmpty(all); // nothing of the 29th is still on its way

    // К6: the first GET /me of 30.11.2026, 10:00.
    await clock.set(sofia('2026-11-30T10:00'));
    let since = await dbNow();
    const me = await api(tokenA, 'GET', '/me');
    expect(me.status).toBe(200); // К6
    expect(me.body).toEqual(meBefore.body); // К6: "със същото тяло както досега"
    expect(me.body).toEqual({
      id: a.userId, email: a.email, fullName: a.fullName,
      workspaces: [{ id: a.workspaceId, name: a.workspaceName, role: 'workspace_owner' }],
    });
    await expect.poll(async () => [await refreshJobCount(a1, since), await refreshJobCount(a2, since)], { timeout: 30_000 }).toEqual([1, 1]); // К6: "точно 2, по една на фирма"
    expect(await refreshJobCount(b1, since)).toBe(0); // К10: the companies of the other workspace are not refreshed

    expect((await refreshed(tokenA, a1)).slice(0, 10)).toBe('2026-11-30');
    await refreshed(tokenA, a2);

    // К7: later the same day, the same user and another one of the workspace.
    const colleague = await addColleague(a, 'Георги Тестов', 'georgi');
    const tokenColleague = await accessToken(colleague.email, colleague.password);
    expect((await api(tokenA, 'GET', '/me')).status).toBe(200);
    expect((await api(tokenColleague, 'GET', '/me')).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    expect([await refreshJobCount(a1, since), await refreshJobCount(a2, since)]).toEqual([1, 1]); // К7

    // К10: the first GET /me of the other workspace refreshes only its company.
    expect((await api(tokenB, 'GET', '/me')).status).toBe(200);
    await expect.poll(() => refreshJobCount(b1, since), { timeout: 30_000 }).toBe(1);
    expect([await refreshJobCount(a1, since), await refreshJobCount(a2, since)]).toEqual([1, 1]);
    await refreshed(tokenB, b1);

    // К8 and К9: 01.12.2026, two first requests of the day at the same time.
    await queuesEmpty(all);
    await clock.set(sofia('2026-12-01T10:00'));
    since = await dbNow();
    let mostAtOnce = 0;
    const watching = (async () => {
      for (let i = 0; i < 40; i += 1) {
        mostAtOnce = Math.max(mostAtOnce, await activeRefreshes(a1), await activeRefreshes(a2));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    })();
    const both = await Promise.all([api(tokenA, 'GET', '/me'), api(tokenColleague, 'GET', '/me')]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    await expect.poll(async () => Math.min(await refreshJobCount(a1, since), await refreshJobCount(a2, since)), { timeout: 30_000 }).toBeGreaterThanOrEqual(1); // К8
    await watching;
    expect(mostAtOnce).toBeLessThanOrEqual(1); // К9: "най-много една чакаща или вървяща"
    expect((await refreshed(tokenA, a1)).slice(0, 10)).toBe('2026-12-01');
    await refreshed(tokenA, a2);
    expect([await refreshJobCount(a1, since), await refreshJobCount(a2, since)]).toEqual([1, 1]); // К9: none twice

    // К14: the state of the dashboard is the one of the day of the refresh. ДДС за 11.2026 of Фирма А is due on
    // 14.12.2026: 8 days ahead on 06.12 (green), 7 days ahead on 07.12 (yellow, ADR-001 §8: "срок след 4 до 7 дни").
    const firmaA = async () => (await dashboard(tokenA, a.workspaceId)).companies.items.find((c) => c.companyId === a1);
    await queuesEmpty(all);
    await clock.set(sofia('2026-12-06T10:00'));
    expect((await api(tokenA, 'GET', '/me')).status).toBe(200);
    await waitDashboard(tokenA, a.workspaceId, (d) => d.companies.items.find((c) => c.companyId === a1)?.nextAction?.daysLeft === 8);
    await expect.poll(async () => (await refreshed(tokenA, a1)).slice(0, 10), { timeout: 60_000 }).toBe('2026-12-06');
    expect(await firmaA()).toMatchObject({ state: 'green', nextAction: { dueDate: '2026-12-14', daysLeft: 8 } });
    await queuesEmpty(all);
    await clock.set(sofia('2026-12-07T10:00'));
    expect((await api(tokenA, 'GET', '/me')).status).toBe(200);
    await expect.poll(async () => (await refreshed(tokenA, a1)).slice(0, 10), { timeout: 60_000 }).toBe('2026-12-07');
    expect(await firmaA()).toMatchObject({ state: 'yellow', nextAction: { dueDate: '2026-12-14', daysLeft: 7 } }); // К14
  } finally {
    await clock.set(new Date(DEFAULT_NOW));
  }
});

test('К6 with many companies: the work of the day of a workspace with 150 companies does not hold the refresh of a company of another workspace', { tag: '@clock' }, async ({ kantora }) => {
  // With the scenarios that run alone (@clock): it fills the queues of the whole stack, and its companies, made by SQL,
  // have no months and no chart, which a scenario that looks at every company of the database (INV-83 К11) would meet.
  test.setTimeout(180_000);
  const a = await kantora(MARIA);
  const tokenA = await accessToken(a.email, a.password);
  const many = await seedFast(
    a,
    Array.from({ length: 150 }, (_, i) => ({ name: `Фирма Много ${String(i + 1)} ЕООД`, eik: testEik(2210, i + 1), state: 'green' as const })),
  );
  const since = await dbNow();
  expect((await api(tokenA, 'GET', '/me')).status).toBe(200); // the first of the day: one refresh per company is queued
  await expect.poll(() => refreshJobCount(many.at(-1) ?? '', since), { timeout: 30_000 }).toBe(1);

  // Another accountant makes a company while those 150 wait: its refresh is over in seconds, not after theirs one by one.
  const b = await kantora(IVAN);
  const tokenB = await accessToken(b.email, b.password);
  const b1 = await createCompany(tokenB, b.workspaceId, FIRMA_V);
  await expect
    .poll(async () => {
      const s = await getState(tokenB, b1);
      return (field<string | null>(s, 'refreshedAt') ?? '') !== '' && field<string | null>(s, 'refreshJobId') === null;
    }, { timeout: 20_000 })
    .toBe(true);
  await queuesEmpty([...many, b1]); // and the 150 are done within the minute
});

test('К15: without an access to the company GET and POST .../bank-accounts, with a valid and with an invalid body, answer 403 with the body of today and write nothing', async ({ kantora }) => {
  const m = await withCompany(kantora);
  const other = await kantora(IVAN);
  const tokenOther = await accessToken(other.email, other.password);

  const read = await call(tokenOther, 'GET', bankAccountsPath(m.companyId));
  const valid = await postBankAccount(tokenOther, m.companyId, { iban: IBAN.dsk, bankName: 'Банка ДСК' });
  const invalid = await postBankAccount(tokenOther, m.companyId, { iban: 'не е IBAN' });
  const noKey = await call(tokenOther, 'POST', bankAccountsPath(m.companyId), { iban: IBAN.dsk, bankName: 'Банка ДСК' });
  for (const answer of [read, valid, invalid, noKey]) {
    expect(answer.status).toBe(403); // К15
    expect(errorOf(answer)).toMatchObject(NO_ACCESS); // К15: "със същото тяло както днес"
  }
  expect(await bankAccountsOf(m.companyId)).toEqual([]); // К15: "в базата не е записано нищо"
  expect((await query('select 1 from app.idempotency_keys where company_id = $1', [m.companyId])).length).toBe(0);
  // A company that does not exist answers the same.
  expect((await call(tokenOther, 'GET', bankAccountsPath(randomUUID()))).status).toBe(403);
  // The accountant of the company still gets the answers of the route: 400 for the invalid body, 201 for the valid one.
  expect((await postBankAccount(m.token, m.companyId, { iban: 'не е IBAN' })).status).toBe(400);
  expect((await postBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: 'Банка ДСК' })).status).toBe(201);
  expect(await listBankAccounts(m.token, m.companyId)).toHaveLength(1);
});

test('К16: company_owner reads the company (GET 200) and may not change it (PATCH 403, the company unchanged)', async ({ kantora }) => {
  const m = await withCompany(kantora);
  const owner = await loggableCompanyOwner(m, m.companyId, 'Петър Собственик', 'petar');
  const tokenOwner = await tokenFor(owner);

  const read = await call(tokenOwner, 'GET', `/companies/${m.companyId}`);
  expect(read.status).toBe(200); // К16
  const version = field<number>(read, 'version');
  const patch = await call(tokenOwner, 'PATCH', `/companies/${m.companyId}`, { phone: '+359 2 999 9999', version });
  expect(patch.status).toBe(403); // К16
  expect(errorOf(patch)).toMatchObject(NO_ACCESS);
  const invalid = await call(tokenOwner, 'PATCH', `/companies/${m.companyId}`, { phone: 12 });
  expect(invalid.status).toBe(403); // also before the body is looked at
  const after = await call(m.token, 'GET', `/companies/${m.companyId}`);
  expect(field<number>(after, 'version')).toBe(version); // К16: "фирмата не е променена"
  expect(field<string>(after, 'phone')).toBe(field<string>(read, 'phone'));
});

test('К17: an accountant whose access to the company is taken away gets 403 on the next request for it', async ({ kantora }) => {
  const m = await withCompany(kantora);
  const colleague = await addColleague(m, 'Георги Тестов', 'georgi');
  await query(
    "insert into app.company_access (id, created_by, company_id, user_id, role, granted_by) values (app.uuid_v7(), $1, $2, $3, 'accountant', $1)",
    [m.userId, m.companyId, colleague.userId],
  );
  const token = await accessToken(colleague.email, colleague.password);
  expect((await call(token, 'GET', bankAccountsPath(m.companyId))).status).toBe(200);

  await query('update app.company_access set revoked_at = now() where company_id = $1 and user_id = $2', [m.companyId, colleague.userId]);
  const next = await call(token, 'GET', bankAccountsPath(m.companyId));
  expect(next.status).toBe(403); // К17: "достъпът се чете на всяка заявка"
  expect(errorOf(next)).toMatchObject(NO_ACCESS);
  expect(errorCode(await call(token, 'GET', `/companies/${m.companyId}`))).toBe('FORBIDDEN');
});

test('К20: vies-check answers the accountant of the company as today; a user without an access gets 403 and VIES is not asked', async ({ kantora }) => {
  const m = await withCompany(kantora);
  const kunde = await createCounterparty(m.token, m.companyId, KUNDE);
  const ok = await checkVies(m.token, m.companyId, kunde.id);
  expect(ok.status).toBe(201); // К20: "първият получава отговора както днес"
  expect(ok.body).toMatchObject({ valid: true, vatNumber: VAT.valid, returnedName: 'Kunde GmbH' });

  // The fake VIES answers this number after 8 seconds and the api waits 5: an answer at once shows VIES was not asked.
  const slow = await createCounterparty(m.token, m.companyId, { ...KUNDE, name: 'Kunde Langsam GmbH', vatNumber: VAT.slow });
  const other = await kantora(IVAN);
  const tokenOther = await accessToken(other.email, other.password);
  const started = Date.now();
  const refused = await checkVies(tokenOther, m.companyId, slow.id);
  expect(refused.status).toBe(403); // К20
  expect(errorOf(refused)).toMatchObject(NO_ACCESS);
  expect(Date.now() - started).toBeLessThan(3_000); // К20: "към VIES не тръгва заявка"
  expect((await viesChecksOf(m.companyId)).filter((c) => c.counterpartyId === slow.id)).toEqual([]);
});
