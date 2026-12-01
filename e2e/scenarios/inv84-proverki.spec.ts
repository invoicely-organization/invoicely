// INV-84 "Фоновите задачи в api и първата проверка: липсващи данни на фирмата": one test per criterion К1–К13 against
// the local stack (the api with the background jobs on, the web, the database). К14 and К15 need their own api process:
// e2e/jobs-process.test.mjs. К16 is the scenario S-08 in s08-lipsvashti-danni.spec.ts. The pure parts (the check, the
// four rules and S11, the queue settings) are in packages/domain/src/checks and apps/api/src/{modules/checks,common/jobs}.
// The contract these tests assume is at the top of e2e/support/findings.ts.
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import type { Kantora, LoginCredentials } from '../support/kantora';
import { box, C, call, createCompany, EIK, errorCode, field, FIRMA_B, saveButton, type CompanyInput } from '../support/companies';
import {
  apiLogLines, checksJobs, CODE, dbNow, dismiss, expectNoWarning, expectWarning, F, findingsOf, listFindings, openFinding,
  openOkDialog, waitChecksRan, waitOpen,
} from '../support/findings';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

// S-08 seed: Фирма Б ООД without city and postal code, the other data there, without VAT registration.
const FIRMA_B_NO_CITY: CompanyInput = { ...FIRMA_B, city: undefined, postalCode: undefined };
// К2: "ДДС регистрация от" 01.03.2024 and no VAT number; the address complete.
const FIRMA_A_NO_VAT: CompanyInput = {
  eik: EIK.firmaA, name: 'Фирма А ЕООД', vatRegisteredFrom: '2024-03-01', street: 'ул. „Тестова“', streetNo: '1', city: 'София',
  postalCode: '1000', region: 'София-град', country: 'BG', phone: '+359 2 000 0000', email: 'office@firma-a.test', startDate: '2026-09-01',
};

async function enter(page: Page, who: LoginCredentials): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
}

async function setup(kantora: (o?: typeof MARIA) => Promise<Kantora>, input: CompanyInput = FIRMA_B_NO_CITY) {
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const id = await createCompany(token, maria.workspaceId, input);
  return { maria, token, id };
}

async function patch(token: string, id: string, changes: Record<string, unknown>) {
  const current = await call(token, 'GET', `/companies/${id}`);
  const r = await call(token, 'PATCH', `/companies/${id}`, { ...changes, version: field<number>(current, 'version') });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r;
}

async function saveField(page: Page, label: string, value: string): Promise<void> {
  await box(page, label).fill(value);
  await saveButton(page).click();
}

test('К1: a company without city and postal code gets, within a minute, "Предупреждение" and "Липсват данни за фактура: град, пощенски код" on its card', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const { maria, token, id } = await setup(kantora);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expectWarning(page, F.missing('град, пощенски код'), 70_000); // К1: "до минута"
  const f = await waitOpen(id);
  expect([f.severity, f.source, f.fingerprint]).toEqual(['warning', 'rule', id]); // Agent notes: warning, rule, key = company id
  const list = await listFindings(token, id);
  expect(list.status).toBe(200); // ADR-002 §9 GET /findings
  expect(JSON.stringify(list.body)).toContain(f.id);
});

test('К2: "ДДС регистрация от" 01.03.2024 without a VAT number shows "Липсва ДДС номер"; a company without VAT registration and VAT number has no such finding', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const { maria, token, id } = await setup(kantora, FIRMA_A_NO_VAT);
  const noVatId = await createCompany(token, maria.workspaceId, FIRMA_B); // without VAT, all data
  const since = '-infinity';
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expectWarning(page, F.onlyVat, 70_000); // К2
  await waitChecksRan(noVatId, since);
  expect(await findingsOf(noVatId)).toEqual([]); // К2: "няма тази находка"
  await page.goto(web(`/c/${noVatId}`));
  await expect(box(page, C.name)).toHaveValue('Фирма Б ООД');
  await expect(page.getByText(F.onlyVat, { exact: true })).toHaveCount(0);
  await expectNoWarning(page, 5_000);
});

test('К3: filling only the city keeps the same finding (same id) with "Липсват данни за фактура: пощенски код" (правило 1)', async ({ page, kantora }) => {
  test.setTimeout(240_000);
  const { maria, id } = await setup(kantora);
  const first = await waitOpen(id);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expectWarning(page, F.missing('град, пощенски код'));
  await saveField(page, C.city, 'Пловдив');
  await expectWarning(page, F.missing('пощенски код'), 70_000); // К3: "до минута ... „Липсват данни за фактура: пощенски код“"
  const all = await findingsOf(id);
  expect(all.map((f) => [f.id, f.status])).toEqual([[first.id, 'open']]); // К3: "същата находка (същото id)"
});

test('К4: filling the postal code too makes the warning disappear and the finding auto_closed (правило 4)', async ({ page, kantora }) => {
  test.setTimeout(240_000);
  const { maria, token, id } = await setup(kantora);
  const first = await waitOpen(id);
  await patch(token, id, { city: 'Пловдив' });
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await saveField(page, C.postalCode, '4000');
  await expectNoWarning(page, 70_000); // К4: "до минута предупреждението изчезва"
  await expect.poll(async () => (await findingsOf(id)).map((f) => [f.id, f.status]), { timeout: 30_000 }).toEqual([[first.id, 'auto_closed']]); // К4
});

test('К5: "Наред е" asks "Защо е наред?"; an empty reason shows "Въведи причина" and saves nothing; with the reason the finding is dismissed and the warning disappears', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const { maria, id } = await setup(kantora);
  const f = await waitOpen(id);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expectWarning(page, F.missing('град, пощенски код'));
  const d = await openOkDialog(page); // К5: "Защо е наред?"
  await d.confirm.click();
  await expect(d.dialog.getByText(F.enterReason, { exact: true })).toBeVisible(); // К5: "под полето пише „Въведи причина“"
  expect((await findingsOf(id)).map((x) => x.status)).toEqual(['open']); // К5: "нищо не се записва"
  await d.reason.fill(F.reason);
  await d.confirm.click();
  await expectNoWarning(page, 15_000); // К5: "предупреждението изчезва"
  await expect.poll(async () => (await findingsOf(id)).map((x) => [x.id, x.status])).toEqual([[f.id, 'dismissed']]); // К5: "отхвърлена"
});

test('К5: the api refuses a dismissal without a reason', async ({ kantora }) => {
  test.setTimeout(120_000);
  const { token, id } = await setup(kantora);
  const f = await waitOpen(id);
  const r = await dismiss(token, id, f.id, { reason: '', version: f.version });
  expect(r.status).toBe(400); // К5 "С празна причина ... нищо не се записва"; ADR-002 §8: 400 invalid input
  expect(errorCode(r)).toBe('VALIDATION_FAILED');
  expect((await findingsOf(id)).map((x) => x.status)).toEqual(['open']);
});

test('К6: after the dismissal a change of the phone and a new run of the check do not bring the warning back (правило 2, S11)', async ({ page, kantora }) => {
  test.setTimeout(240_000);
  const { maria, token, id } = await setup(kantora);
  const f = await waitOpen(id);
  expect((await dismiss(token, id, f.id, { reason: F.reason, version: f.version })).status).toBe(200); // К5
  const since = await dbNow();
  await patch(token, id, { phone: '+359 32 000 001' });
  await waitChecksRan(id, since); // К6: "проверката мине пак"
  expect((await findingsOf(id)).map((x) => [x.id, x.status])).toEqual([[f.id, 'dismissed']]); // К6: правило 2
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expect(box(page, C.phone)).toHaveValue('+359 32 000 001');
  await expectNoWarning(page, 5_000); // К6: "предупреждението не се връща"
});

test('К7: after the auto-close (К4), deleting the city gives a new open finding with a new id, and the old one stays auto_closed (правило 3)', async ({ page, kantora }) => {
  test.setTimeout(300_000);
  const { maria, token, id } = await setup(kantora);
  const first = await waitOpen(id);
  await patch(token, id, { city: 'Пловдив', postalCode: '4000' });
  await expect.poll(async () => (await findingsOf(id)).map((x) => x.status), { timeout: 90_000, intervals: [1000] }).toEqual(['auto_closed']); // К4
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await saveField(page, C.city, '');
  await expectWarning(page, F.missing('град'), 70_000); // К7 / S-08 step 4
  const all = await findingsOf(id);
  expect(all).toHaveLength(2);
  expect(all[0]).toMatchObject({ id: first.id, status: 'auto_closed' }); // К7: "старата остава auto_closed"
  expect(all[1]?.status).toBe('open'); // К7: "нова отворена находка"
  expect(all[1]?.id).not.toBe(first.id); // К7: "с ново id"
});

test('К8: five changes of the company in 20 seconds run checks.run with key {companyId}:company once, about 30 s after the first change', async ({ kantora }) => {
  test.setTimeout(240_000);
  const { token, id } = await setup(kantora);
  await waitChecksRan(id, '-infinity'); // the run of the creation is over
  const since = await dbNow();
  const firstAt = Date.parse(since);
  for (let i = 1; i <= 5; i += 1) {
    await patch(token, id, { phone: `+359 32 000 01${i}` }); // К8: "сменя фирмата 5 пъти"
    if (i < 5) await new Promise((r) => setTimeout(r, 4_000)); // 5 changes within 20 s
  }
  await waitChecksRan(id, since, 120_000);
  await new Promise((r) => setTimeout(r, 15_000)); // nothing else comes after it
  const jobs = await checksJobs(id, since);
  expect(jobs).toHaveLength(1); // К8: "върви веднъж"
  const startedAt = Date.parse(jobs[0]?.startedOn ?? '');
  const delayS = (startedAt - firstAt) / 1000;
  // К8: "около 30 s след първата промяна" (ADR-002 §6 правило 5: "с начало след 30 s"); pg-boss polls every few s.
  expect(delayS).toBeGreaterThanOrEqual(28);
  expect(delayS).toBeLessThanOrEqual(45);
});

test('К9: the company has exactly one open finding company.missing-invoice-data: the database refuses a second open one for the same key', async ({ kantora }) => {
  test.setTimeout(180_000);
  const { token, id } = await setup(kantora);
  const f = await waitOpen(id);
  // Many changes close together: several runs for one company.
  for (let i = 1; i <= 3; i += 1) await patch(token, id, { phone: `+359 32 000 02${i}` });
  await new Promise((r) => setTimeout(r, 45_000));
  expect((await findingsOf(id)).filter((x) => x.status === 'open').map((x) => x.id)).toEqual([f.id]); // К9 "точно една"
  // ADR-010 / ADR-003 §18: a unique key (company, code, fingerprint) among the open findings, so two parallel runs
  // cannot make two. The second open row of a parallel run is refused by the database (unique_violation 23505).
  const error = await inTx(async (c) => {
    try {
      // A copy of the open row with a new id: every column as it is, so only the key of the open findings can refuse it.
      await c.query('create temp table inv84_copy on commit drop as select * from app.findings where id = $1', [f.id]);
      await c.query('update inv84_copy set id = app.uuid_v7()');
      await c.query('insert into app.findings select * from inv84_copy');
      return 'inserted';
    } catch (e) {
      return (e as { code?: string }).code ?? String(e);
    }
  }).catch((e: { code?: string }) => e.code ?? String(e));
  expect(error).toBe('23505'); // К9
  expect((await findingsOf(id)).filter((x) => x.status === 'open')).toHaveLength(1);
});

test('К10: when the save of the company is refused (409 VERSION_CONFLICT), no checks.run stays in the queue for it', async ({ kantora }) => {
  test.setTimeout(180_000);
  const { token, id } = await setup(kantora);
  const old = field<number>(await call(token, 'GET', `/companies/${id}`), 'version');
  const changed = await patch(token, id, { phone: '+359 32 000 031' });
  expect(field<number>(changed, 'version')).not.toBe(old);
  // The run that covers the accepted change is over. The change comes within the 30 s of the job of the creation, so
  // that one job covers both (ADR-002 §6 правило 5, `stately`; К8): no job of its own is made for the change.
  await waitChecksRan(id, '-infinity', 90_000);
  const since = await dbNow();
  const r = await call(token, 'PATCH', `/companies/${id}`, { city: 'Пловдив', version: old }); // the version seen before
  expect(r.status).toBe(409); // К10
  expect(errorCode(r)).toBe('VERSION_CONFLICT');
  expect(await checksJobs(id, since)).toEqual([]); // К10: "в опашката не остава checks.run"
  await new Promise((res) => setTimeout(res, 40_000));
  expect(await checksJobs(id, since)).toEqual([]);
});

test('К11: checks.run that fails on the third attempt goes to checks.dead-letter, the company gets job.failed (warning, rule) "Автоматичната проверка на фирмата не мина", and the log has an error line with the queue and the company id, without names and emails', async ({ page, kantora }) => {
  test.setTimeout(420_000);
  const maria = await kantora(MARIA);
  const token = await accessToken(maria.email, maria.password);
  const id = await createCompany(token, maria.workspaceId, FIRMA_B_NO_CITY);
  const fn = `inv84_fail_${id.replace(/-/g, '')}`;
  // A failure of this company's check only: writing its finding raises (the job of the creation starts 30 s later).
  await query(`create function app.${fn}() returns trigger language plpgsql as $$
    begin
      if new.company_id = '${id}'::uuid and new.check_code = '${CODE}' then raise exception 'INV-84 К11 test failure'; end if;
      return new;
    end $$`);
  await query(`create trigger ${fn} before insert or update on app.findings for each row execute function app.${fn}()`);
  try {
    await expect
      .poll(async () => (await query(`select 1 from pgboss.job where name = 'checks.dead-letter' and data::text like $1`, [`%${id}%`])).length, { timeout: 300_000, intervals: [2000] })
      .toBeGreaterThan(0); // К11: "задачата отива в checks.dead-letter"
    const failedRuns = await checksJobs(id);
    expect(failedRuns.map((j) => j.state)).toEqual(['failed']); // the job of the creation, failed after its last attempt
    const jf = await waitOpen(id, 'job.failed', 120_000);
    expect([jf.severity, jf.source]).toEqual(['warning', 'rule']); // К11; ADR-010 "Тежест"
    await enter(page, maria);
    await page.goto(web(`/c/${id}`));
    await expectWarning(page, F.jobFailed, 30_000); // К11
    const lines = apiLogLines().filter((l) => l.includes(id));
    const errorLine = lines.find((l) => /"level":\s*(50|"error")/.test(l) && l.includes('checks.run'));
    expect(errorLine, `an error line with checks.run and ${id} in the api log`).toBeTruthy(); // К11
    for (const l of lines) {
      expect(l).not.toContain('Фирма Б ООД'); // К11 "без имена"; ADR-013
      expect(l).not.toContain('Мария Тестова');
      expect(l).not.toContain(maria.email); // К11 "без имейли"
      expect(l).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    }
  } finally {
    await query(`drop trigger if exists ${fn} on app.findings`);
    await query(`drop function if exists app.${fn}()`);
  }
});

test('К12: "Наред е" clicked twice quickly in the dialog dismisses the finding once, and the audit has one row: who, when and the reason', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const { maria, id } = await setup(kantora);
  const f = await waitOpen(id);
  await enter(page, maria);
  await page.goto(web(`/c/${id}`));
  await expectWarning(page, F.missing('град, пощенски код'));
  const d = await openOkDialog(page);
  await d.reason.fill(F.reason);
  await d.confirm.dblclick(); // К12: "два пъти бързо"
  await expectNoWarning(page, 15_000);
  await expect.poll(async () => (await findingsOf(id)).map((x) => [x.id, x.status])).toEqual([[f.id, 'dismissed']]); // К12 "веднъж"
  await new Promise((r) => setTimeout(r, 2_000));
  // The audit of the finding itself (ADR-003 §19: the trigger writes the changed fields of the row). The answer kept
  // for the Idempotency-Key is another table and not a second dismissal.
  const audit = await query<{ actor: string | null; at: string | null; text: string }>(
    `select actor_user_id::text as actor, at::text as at, coalesce(changes::text, '') as text from app.audit_log
      where table_name = 'findings' and row_id = $1 and action = 'update' and changes -> 'status' ->> 1 = 'dismissed'`,
    [f.id],
  );
  expect(audit).toHaveLength(1); // К12: "одитът има един запис"
  expect(audit[0]?.actor).toBe(maria.userId); // К12: "кой"
  expect(audit[0]?.at).toBeTruthy(); // К12: "кога"
  expect(audit[0]?.text).toContain(F.reason); // К12: "с каква причина"
});

test('К13: a user of another workspace gets 403 for the findings of my company and for a dismissal, and the screen says "Нямаш достъп до тази фирма"', async ({ page, kantora }) => {
  test.setTimeout(180_000);
  const { id } = await setup(kantora);
  const f = await waitOpen(id);
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  expect((await listFindings(ivanToken, id)).status).toBe(403); // К13
  expect((await dismiss(ivanToken, id, f.id, { reason: F.reason, version: f.version })).status).toBe(403); // К13
  expect((await openFinding(id))?.id).toBe(f.id); // nothing changed
  await enter(page, ivan);
  await page.goto(web(`/c/${id}`));
  await expect(page.getByText(F.noAccess, { exact: true })).toBeVisible(); // К13
  await expect(page.getByText(F.missing('град, пощенски код'), { exact: true })).toHaveCount(0);
});

test('К14: the api of the stack logged that the background jobs started', async () => {
  // К14 / staging step 5: "Логът на api показва, че фоновите задачи са тръгнали". The setting off and the queue
  // settings in pg-boss are in e2e/jobs-process.test.mjs.
  expect(apiLogLines().some((l) => /фоновите задачи са тръгнали|background jobs started/i.test(l))).toBe(true);
});
