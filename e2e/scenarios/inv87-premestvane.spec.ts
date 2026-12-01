// INV-87 "Местя фирма в друга кантора": one test per criterion К1–К18 against the local stack (the api, the database
// and the web). К14 is the scenarios S-17 (s17-mestya-firma.spec.ts) and S-18 step 7 (s18-odit.inv-87.spec.ts). The
// contract these tests assume is at the top of e2e/support/transfers.ts.
//
// Data: three workspaces (the "Готово е, когато" of INV-87): Кантора А with Мария (creator) and Петър, and Фирма А
// ЕООД and Фирма Б ООД; Кантора Б with Иван (creator) and Елена, and Фирма В ЕООД; a third workspace with Георги.
// Made-up emails on `.test` and made-up ЕИК (doc "Регресионни сценарии (E2E)", "Данните").
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { call, createCompany, EIK } from '../support/companies';
import { query } from '../support/db';
import { uniqueEmail } from '../support/kantora';
import {
  acceptTransfer, accessesOf, activeRole, cancelTransfer, companyAuditRows, companyCount, companyTransfers, dashboardNames,
  declineTransfer, errorOf, expectOutlined, FIRMA_A, finishOperation, incomingTransfers, items, moveDialog, moveLink,
  operationOf, orangeIn, requested, requestRow, requestTransfer, seedCompanyOwner, seedThree, sendRequest,
  sofiaDateTime, T, toast, transferEvents, transfersOf, whileRowLocked, workspaceOfCompany, type Person,
} from '../support/transfers';

test.skip(!isLocal, 'local stack only');

async function inBrowser(page: Page, who: Person, path = '/'): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
  if (path !== '/') await page.goto(web(path));
}

// The y of the bottom edge of an element.
async function bottomOf(locator: ReturnType<Page['getByRole']>): Promise<number> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('not on the screen');
  return b.y + b.height;
}

test('К1, К15, К16: „Премести в друга кантора“ at the bottom of „Данни на фирмата“, the dialog, the request, „Чака приемане от …“ and „Откажи заявката“', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  await inBrowser(page, s.maria, `/c/${s.firmaA}`);

  // К15: the link is at the very bottom of the page, under the form of the data.
  const link = moveLink(page).first();
  await expect(link).toBeVisible();
  const save = page.getByRole('button', { name: 'Запиши', exact: true });
  expect((await link.boundingBox())?.y ?? 0).toBeGreaterThan(await bottomOf(save));

  // К15: the dialog: title, the muted line, one field, the orange „Изпрати заявката“ and the white „Отказ“.
  await link.click();
  const dialog = moveDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: T.move, exact: true })).toBeVisible();
  const intro = dialog.getByText(T.intro('Фирма А ЕООД'), { exact: true });
  await expect(intro).toBeVisible();
  const muted = await colourOf(page, 'text-muted-foreground');
  expect(await intro.evaluate((el) => getComputedStyle(el).color)).toBe(muted); // "приглушен ред"
  await expect(dialog.getByRole('textbox')).toHaveCount(1); // "едно поле"
  await expect(dialog.getByLabel(T.email, { exact: true })).toBeVisible();
  expect(await orangeIn(page, '[role="dialog"]')).toEqual([T.send]); // "оранжев бутон „Изпрати заявката“"
  await expectOutlined(page, dialog.getByRole('button', { name: T.close, exact: true })); // "бял с контур „Отказ“"

  // К15: „Отказ“ and Esc close the dialog without saving.
  await dialog.getByLabel(T.email, { exact: true }).fill(s.ivan.email);
  await dialog.getByRole('button', { name: T.close, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await link.click();
  await expect(dialog.getByLabel(T.email, { exact: true })).toHaveValue('');
  await dialog.getByLabel(T.email, { exact: true }).fill(s.ivan.email);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await transfersOf(s.firmaA)).toHaveLength(0);

  // К1, К16: the request; the dialog closes, the toast, I stay on „Данни на фирмата“, the link gives way.
  await sendRequest(page, s.ivan.email);
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, T.sent(s.ivan.email))).toBeVisible(); // К16
  await expect(page).toHaveURL(new RegExp(`/c/${s.firmaA}$`)); // К16: "оставам в „Данни на фирмата“"
  await expect(page.getByText(T.waiting(s.ivan.email), { exact: true })).toBeVisible(); // К1, К16
  const cancel = page.getByRole('button', { name: T.cancel, exact: true });
  await expect(cancel).toBeVisible(); // К1
  await expectOutlined(page, cancel); // К16: "бял с контур бутон „Откажи заявката“"
  await expect(moveLink(page)).toHaveCount(0); // К16: "на мястото на връзката"
  const [row] = await transfersOf(s.firmaA);
  expect(row?.status).toBe('pending'); // К1
  expect(row?.fromWorkspaceId).toBe(s.maria.workspaceId);
  expect(row?.toWorkspaceId).toBe(s.ivan.workspaceId);
  expect(row?.requestedBy).toBe(s.maria.userId);
  expect(row?.toEmail.toLowerCase()).toBe(s.ivan.email.toLowerCase());

  // К1: after a reload the card still says it (it comes from the api).
  await page.reload();
  await expect(page.getByText(T.waiting(s.ivan.email), { exact: true })).toBeVisible();

  // К16: „Откажи заявката“: the toast and the link back.
  await page.getByRole('button', { name: T.cancel, exact: true }).click();
  await expect(toast(page, T.cancelled)).toBeVisible();
  await expect(moveLink(page).first()).toBeVisible();
  await expect(page.getByText(T.waiting(s.ivan.email), { exact: true })).toHaveCount(0);
  expect((await transfersOf(s.firmaA))[0]?.status).toBe('cancelled');
});

async function colourOf(page: Page, cls: string): Promise<string> {
  return page.evaluate((c) => {
    const probe = document.createElement('span');
    probe.className = c;
    document.body.append(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, cls);
}

test('К2: an empty email, an email of nobody in another workspace and one of the same workspace: the text under the field, the dialog stays, no request', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  const stranger = uniqueEmail('nikoy', 'nikade.test');

  // The api: 400 with the field and the text, nothing saved.
  for (const [email, text] of [
    ['', T.required],
    [stranger, T.noWorkspace],
    [s.petar.email, T.sameWorkspace],
    [s.maria.email, T.sameWorkspace],
  ] as const) {
    const r = await requestTransfer(s.maria.token, s.firmaA, email);
    expect(r.status, `${email}: ${JSON.stringify(r.body)}`).toBe(400);
    expect(errorOf(r).fields.find((f) => f.path === 'email')?.message).toBe(text); // К2
  }
  expect(await transfersOf(s.firmaA)).toHaveLength(0); // К2: "заявка не се записва"

  // The screen: under the field, and the dialog stays open (К15).
  await inBrowser(page, s.maria, `/c/${s.firmaA}`);
  const dialog = moveDialog(page);
  const field = dialog.getByLabel(T.email, { exact: true });
  for (const [email, text] of [
    ['', T.required],
    [stranger, T.noWorkspace],
    [s.petar.email, T.sameWorkspace],
  ] as const) {
    await sendRequest(page, email);
    const message = dialog.getByText(text, { exact: true });
    await expect(message).toBeVisible();
    expect((await message.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual((await bottomOf(field)) - 1); // "под полето"
    await expect(dialog).toBeVisible();
  }
  expect(await transfersOf(s.firmaA)).toHaveLength(0);
});

test('К3: a second request while one is pending: 409 and „Фирмата вече има чакаща заявка за преместване“ under the field', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  await inBrowser(page, s.petar, `/c/${s.firmaA}`);
  await moveLink(page).first().click(); // Петър opens the dialog …
  await requested(s.maria.token, s.firmaA, s.ivan.email); // … while Мария sends a request
  const second = await requestTransfer(s.maria.token, s.firmaA, s.elena.email);
  expect(second.status).toBe(409); // К3
  expect(errorOf(second).code).toBe('TRANSFER_ALREADY_PENDING');
  expect(errorOf(second).message).toBe(T.alreadyPending); // К3

  await sendRequest(page, s.elena.email);
  const dialog = moveDialog(page);
  await expect(dialog.getByText(T.alreadyPending, { exact: true })).toBeVisible(); // К3, К15: under the field
  await expect(dialog).toBeVisible();
  expect((await transfersOf(s.firmaA)).filter((t) => t.status === 'pending')).toHaveLength(1);
});

test('К4: every member of Б sees „Заявка за преместване: Фирма А ЕООД от Кантора А“ with „Приеми“ and „Откажи“; А and the third do not', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);

  // The api: the request is in the list of Б for both its members, not in the lists of А and of the third.
  for (const p of [s.ivan, s.elena]) {
    const list = items(await incomingTransfers(p.token, s.ivan.workspaceId));
    expect(list.map((t) => t['id'])).toEqual([id]);
    expect(list[0]?.['companyName']).toBe('Фирма А ЕООД');
    expect(list[0]?.['fromWorkspaceName']).toBe('Кантора А');
  }
  expect(items(await incomingTransfers(s.maria.token, s.maria.workspaceId))).toHaveLength(0);
  expect(items(await incomingTransfers(s.petar.token, s.maria.workspaceId))).toHaveLength(0);
  expect(items(await incomingTransfers(s.georgi.token, s.georgi.workspaceId))).toHaveLength(0);
  expect((await incomingTransfers(s.georgi.token, s.ivan.workspaceId)).status).toBe(403); // not his workspace

  // The screen: Елена (not the creator of Б) sees the row with both buttons.
  await inBrowser(page, s.elena);
  const row = requestRow(page, 'Фирма А ЕООД', 'Кантора А');
  await expect(row).toBeVisible(); // К4
  await expect(row.getByRole('button', { name: T.accept, exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: T.decline, exact: true })).toBeVisible();
});

test('К5: „Приеми“: Фирма А is in the list of Б with all its data and the same company_id; the number of companies does not change', async ({ kantora }) => {
  const s = await seedThree(kantora);
  // A finding of the company, as the dead letter of a queue leaves it (INV-84), so that the findings travel too. Its key
  // is of another queue than checks.run, so the checks of the company do not close it meanwhile.
  await query(
    `insert into app.findings (id, company_id, check_code, fingerprint, entity_type, entity_id, severity, source, message)
     values (app.uuid_v7(), $1, 'job.failed', 'bank.import:company', 'company', $1, 'warning', 'rule',
             'Автоматичната проверка на фирмата не мина')`,
    [s.firmaA],
  );
  const before = await call(s.maria.token, 'GET', `/companies/${s.firmaA}`);
  const periodsBefore = await call(s.maria.token, 'GET', `/companies/${s.firmaA}/periods`);
  const findingsBefore = await call(s.maria.token, 'GET', `/companies/${s.firmaA}/findings`);
  const count = await companyCount();

  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const r = await acceptTransfer(s.ivan.token, s.ivan.workspaceId, id);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect((r.body as { status?: string }).status).toBe('accepted');

  expect(await dashboardNames(s.ivan.token, s.ivan.workspaceId)).toContain('Фирма А ЕООД'); // К5: "в списъка на Б"
  const after = await call(s.ivan.token, 'GET', `/companies/${s.firmaA}`);
  expect(after.status).toBe(200);
  const b = before.body as Record<string, unknown>;
  const a = after.body as Record<string, unknown>;
  expect(a['id']).toBe(s.firmaA); // К5: "със същото company_id"
  for (const f of ['name', 'eik', 'vatNumber', 'street', 'streetNo', 'city', 'postalCode', 'region', 'country', 'phone', 'email', 'startDate']) {
    expect(a[f], f).toEqual(b[f]); // К5: "име, ЕИК, адрес, телефон"
  }
  expect(a['workspaceId']).toBe(s.ivan.workspaceId);
  expect((await call(s.ivan.token, 'GET', `/companies/${s.firmaA}/periods`)).body).toEqual(periodsBefore.body); // К5: периоди
  const findingsAfter = items(await call(s.ivan.token, 'GET', `/companies/${s.firmaA}/findings`));
  expect(findingsAfter.map((f) => f['id'])).toEqual(items(findingsBefore).map((f) => f['id'])); // К5: находки
  expect(findingsAfter).toHaveLength(1);
  expect(await companyCount()).toBe(count); // К5: "броят фирми в базата не се сменя"
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.ivan.workspaceId);
});

test('К6: after the move every member of А loses the access (revoked_at, the row stays), every member of Б gets accountant, company_owner stays; А gets 403 and „Нямаш достъп до тази фирма“', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  const owner = await seedCompanyOwner(s.firmaA, s.maria.userId);
  const rowsBefore = await accessesOf(s.firmaA);
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  expect((await acceptTransfer(s.ivan.token, s.ivan.workspaceId, id)).status).toBe(200);

  const rows = await accessesOf(s.firmaA);
  for (const p of [s.maria, s.petar]) {
    const theirs = rows.filter((r) => r.userId === p.userId);
    expect(theirs.length).toBeGreaterThanOrEqual(1); // "записът не се трие"
    expect(theirs.every((r) => r.revokedAt !== null)).toBe(true); // К6: "revoked_at е попълнено"
  }
  expect(rows.length).toBeGreaterThanOrEqual(rowsBefore.length); // nothing deleted
  expect(await activeRole(s.firmaA, s.ivan.userId)).toBe('accountant'); // К6
  expect(await activeRole(s.firmaA, s.elena.userId)).toBe('accountant'); // К6
  expect(await activeRole(s.firmaA, owner)).toBe('company_owner'); // К6: "достъпът company_owner остава"

  for (const p of [s.maria, s.petar]) {
    expect(await dashboardNames(p.token, s.maria.workspaceId)).not.toContain('Фирма А ЕООД'); // К6
    const r = await call(p.token, 'GET', `/companies/${s.firmaA}`);
    expect(r.status).toBe(403); // К6
    expect(errorOf(r).message).toBe(T.noAccess);
  }
  await inBrowser(page, s.maria, `/c/${s.firmaA}`);
  await expect(page.getByText(T.noAccess, { exact: true })).toBeVisible(); // К6: "старият ѝ адрес"
  await expect(page.getByText(EIK.firmaA)).toHaveCount(0);
});

test('К7: „Откажи“ by a member of Б: declined, Фирма А stays in А, the members of А keep their access', async ({ kantora }) => {
  const s = await seedThree(kantora);
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const r = await declineTransfer(s.elena.token, s.ivan.workspaceId, id);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect((await transfersOf(s.firmaA))[0]?.status).toBe('declined'); // К7
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.maria.workspaceId); // К7: "остава в А"
  expect(await activeRole(s.firmaA, s.maria.userId)).toBe('accountant'); // К7
  expect(await activeRole(s.firmaA, s.petar.userId)).toBe('accountant');
  expect(await activeRole(s.firmaA, s.ivan.userId)).toBeNull();
  expect(items(await incomingTransfers(s.ivan.token, s.ivan.workspaceId))).toHaveLength(0);
});

test('К8: „Откажи заявката“ by a member of А: cancelled, and the members of Б no longer see it', async ({ kantora }) => {
  const s = await seedThree(kantora);
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  expect(items(await incomingTransfers(s.ivan.token, s.ivan.workspaceId))).toHaveLength(1);
  const r = await cancelTransfer(s.petar.token, s.firmaA, id);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect((await transfersOf(s.firmaA))[0]?.status).toBe('cancelled'); // К8
  for (const p of [s.ivan, s.elena]) expect(items(await incomingTransfers(p.token, s.ivan.workspaceId))).toHaveLength(0); // К8
  expect(items(await companyTransfers(s.maria.token, s.firmaA))).toHaveLength(0);
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.maria.workspaceId);
});

test('К9: an invited colleague of А starts it and a member of Б who is not the creator accepts it; a member of the third workspace gets 403', async ({ kantora }) => {
  const s = await seedThree(kantora);
  // The third workspace may neither start a transfer of Фирма А …
  const start = await requestTransfer(s.georgi.token, s.firmaA, s.ivan.email);
  expect(start.status).toBe(403); // К9
  expect(await transfersOf(s.firmaA)).toHaveLength(0);

  // … nor accept or decline the request to Б.
  const id = await requested(s.petar.token, s.firmaA, s.ivan.email); // К9: Петър, not the creator of А
  expect((await acceptTransfer(s.georgi.token, s.ivan.workspaceId, id)).status).toBe(403); // К9
  expect((await declineTransfer(s.georgi.token, s.ivan.workspaceId, id)).status).toBe(403);
  expect((await cancelTransfer(s.georgi.token, s.firmaA, id)).status).toBe(403);
  expect((await transfersOf(s.firmaA))[0]?.status).toBe('pending');

  const r = await acceptTransfer(s.elena.token, s.ivan.workspaceId, id); // К9: Елена, not the creator of Б
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.ivan.workspaceId);
  const [row] = await transfersOf(s.firmaA);
  expect(row?.requestedBy).toBe(s.petar.userId);
  expect(row?.acceptedBy).toBe(s.elena.userId);
});

test('К10: „Приеми“ while the company has an operation queued or running: 409 COMPANY_HAS_RUNNING_JOBS, the request stays pending and the company in А', async ({ kantora }) => {
  const s = await seedThree(kantora);
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  for (const status of ['queued', 'running'] as const) {
    const op = await operationOf(s.firmaA, s.maria.userId, status);
    const r = await acceptTransfer(s.ivan.token, s.ivan.workspaceId, id);
    expect(r.status).toBe(409); // К10
    expect(errorOf(r).code).toBe('COMPANY_HAS_RUNNING_JOBS');
    expect(errorOf(r).message).toBe(T.runningJobs);
    expect((await transfersOf(s.firmaA))[0]?.status).toBe('pending'); // К10
    expect(await workspaceOfCompany(s.firmaA)).toBe(s.maria.workspaceId); // К10
    expect(await activeRole(s.firmaA, s.ivan.userId)).toBeNull(); // nothing of the move stays
    expect(await activeRole(s.firmaA, s.maria.userId)).toBe('accountant');
    await finishOperation(op);
  }
  // After the end of the operation it goes through.
  expect((await acceptTransfer(s.ivan.token, s.ivan.workspaceId, id)).status).toBe(200);
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.ivan.workspaceId);
});

test('К11: „Приеми“ twice quickly moves once and the audit has it once; a cancel and an accept at once: one passes, the other gets 409 „Заявката вече не е активна“', async ({ kantora }) => {
  const s = await seedThree(kantora);
  // The same press twice (one Idempotency-Key) and two presses (two keys), at once.
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const same = randomUUID();
  const answers = await whileRowLocked(id, () =>
    Promise.all([
      acceptTransfer(s.ivan.token, s.ivan.workspaceId, id, 1, same),
      acceptTransfer(s.ivan.token, s.ivan.workspaceId, id, 1, same),
      acceptTransfer(s.ivan.token, s.ivan.workspaceId, id, 1),
    ]),
  );
  // One of the two presses moves the company; the same key twice answers the same; the other press gets 409.
  expect(answers[0]?.status).toBe(answers[1]?.status);
  expect(answers.map((a) => a.status).sort()).toEqual(answers[2]?.status === 200 ? [200, 409, 409] : [200, 200, 409]);
  for (const a of answers.filter((x) => x.status !== 200)) {
    expect(a.status).toBe(409);
    expect(errorOf(a).message).toBe(T.notPending); // К11
  }
  const moves = (await companyAuditRows(s.firmaA)).filter((r) => r.tableName === 'companies' && r.action === 'update' && 'workspace_id' in r.changes);
  expect(moves).toHaveLength(1); // К11: "преместването е едно"
  expect((await transferEvents(s.firmaA)).filter((e) => e.eventKind === 'company_transfer.accepted')).toHaveLength(1); // К11: "одитът го има веднъж"

  // А cancels while Б accepts (Фирма Б ООД).
  const id2 = await requested(s.maria.token, s.firmaB, s.ivan.email);
  const [cancel, accept] = await whileRowLocked(id2, () =>
    Promise.all([cancelTransfer(s.maria.token, s.firmaB, id2), acceptTransfer(s.ivan.token, s.ivan.workspaceId, id2)]),
  );
  expect([cancel.status, accept.status].sort()).toEqual([200, 409]); // К11: "минава само едното действие"
  const loser = cancel.status === 409 ? cancel : accept;
  expect(errorOf(loser).code).toBe('TRANSFER_NOT_PENDING');
  expect(errorOf(loser).message).toBe(T.notPending); // К11
  const [row] = await transfersOf(s.firmaB);
  if (cancel.status === 200) {
    expect(row?.status).toBe('cancelled');
    expect(await workspaceOfCompany(s.firmaB)).toBe(s.maria.workspaceId);
  } else {
    expect(row?.status).toBe('accepted');
    expect(await workspaceOfCompany(s.firmaB)).toBe(s.ivan.workspaceId);
  }
});

test('К12: Б already has a company with the ЕИК: 409 „В кантората вече има фирма с този ЕИК“ and Фирма А stays in А', async ({ kantora }) => {
  const s = await seedThree(kantora);
  await createCompany(s.ivan.token, s.ivan.workspaceId, { ...FIRMA_A, name: 'Фирма А в Б ЕООД' }); // the same ЕИК in Б
  const id = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const r = await acceptTransfer(s.ivan.token, s.ivan.workspaceId, id);
  expect(r.status).toBe(409); // К12
  expect(errorOf(r).code).toBe('EIK_ALREADY_IN_WORKSPACE');
  expect(errorOf(r).message).toBe(T.eikInWorkspace); // К12
  expect(await workspaceOfCompany(s.firmaA)).toBe(s.maria.workspaceId); // К12: "остава в А"
  expect((await transfersOf(s.firmaA))[0]?.status).toBe('pending');
  expect(await activeRole(s.firmaA, s.ivan.userId)).toBeNull();
});

test('К13: requested, accepted, declined and cancelled: the audit keeps who, when, which company, from which and to which workspace, and the accesses taken and given', async ({ kantora }) => {
  const s = await seedThree(kantora);
  const cancelled = await requested(s.maria.token, s.firmaA, s.ivan.email);
  expect((await cancelTransfer(s.petar.token, s.firmaA, cancelled)).status).toBe(200);
  const declined = await requested(s.maria.token, s.firmaA, s.ivan.email);
  expect((await declineTransfer(s.ivan.token, s.ivan.workspaceId, declined)).status).toBe(200);
  const accepted = await requested(s.petar.token, s.firmaA, s.elena.email);
  expect((await acceptTransfer(s.elena.token, s.ivan.workspaceId, accepted)).status).toBe(200);

  const events = await transferEvents(s.firmaA);
  const expected = [
    ['company_transfer.requested', cancelled, s.maria],
    ['company_transfer.cancelled', cancelled, s.petar],
    ['company_transfer.requested', declined, s.maria],
    ['company_transfer.declined', declined, s.ivan],
    ['company_transfer.requested', accepted, s.petar],
    ['company_transfer.accepted', accepted, s.elena],
  ] as const;
  expect(events.map((e) => [e.eventKind, e.changes['transferId']])).toEqual(expected.map(([k, t]) => [k, t]));
  for (const [i, [, , who]] of expected.entries()) {
    const e = events[i];
    expect(e?.actorUserId).toBe(who.userId); // К13: "кой"
    expect(e?.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // "кога"
    expect(e?.changes['companyId']).toBe(s.firmaA); // "коя фирма"
    expect(e?.changes['fromWorkspaceId']).toBe(s.maria.workspaceId); // "от коя"
    expect(e?.changes['toWorkspaceId']).toBe(s.ivan.workspaceId); // "към коя кантора"
  }

  // The accesses: the revocations of А and the grants to Б are row changes of company_access, by the one who accepted.
  const rows = (await companyAuditRows(s.firmaA)).filter((r) => r.tableName === 'company_access' && r.actorUserId === s.elena.userId);
  const revoked = rows.filter((r) => r.action === 'update' && 'revoked_at' in r.changes);
  const granted = rows.filter((r) => r.action === 'insert');
  expect(revoked).toHaveLength(2); // Мария and Петър
  expect(granted.map((r) => r.changes['user_id']).sort()).toEqual([s.ivan.userId, s.elena.userId].sort()); // Иван and Елена
  // The move of the company itself: workspace_id from А to Б.
  const move = (await companyAuditRows(s.firmaA)).find(
    (r) => r.tableName === 'companies' && r.action === 'update' && 'workspace_id' in r.changes,
  );
  expect(move?.changes['workspace_id']).toEqual([s.maria.workspaceId, s.ivan.workspaceId]);
});

test('К17, К18: the row on „Табло“ above the list, „Приеми“ with its toast; „Откажи“ with its toast; the errors of К10 and К12 as a toast while the row stays', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  const idA = await requested(s.maria.token, s.firmaA, s.ivan.email);
  const [rowA] = await transfersOf(s.firmaA);

  await inBrowser(page, s.ivan);
  const row = requestRow(page, 'Фирма А ЕООД', 'Кантора А');
  await expect(row).toBeVisible();
  // К17: the outlined card above the list, the muted "поискана на …", the chip and the two white buttons.
  const list = page.getByRole('main').getByRole('link', { name: /Фирма В ЕООД/ }).first();
  expect(await bottomOf(row)).toBeLessThanOrEqual((await list.boundingBox())?.y ?? 0);
  await expect(row).toHaveAttribute('class', /inset-shadow-line/);
  const when = row.getByText(T.requestedAt(sofiaDateTime(rowA?.requestedAt ?? '')), { exact: true });
  await expect(when).toBeVisible();
  expect(await when.evaluate((el) => getComputedStyle(el).color)).toBe(await colourOf(page, 'text-muted-foreground'));
  await expect(row.locator('[data-slot="badge"]', { hasText: T.chip })).toBeVisible();
  await expectOutlined(page, row.getByRole('button', { name: T.accept, exact: true }));
  await expectOutlined(page, row.getByRole('button', { name: T.decline, exact: true }));

  // К18: the error of К10 as a toast; the row stays.
  const op = await operationOf(s.firmaA, s.maria.userId, 'running');
  await row.getByRole('button', { name: T.accept, exact: true }).click();
  await expect(toast(page, T.runningJobs)).toBeVisible();
  await expect(row).toBeVisible();
  await finishOperation(op);

  // К18: the error of К12 as a toast; the row stays.
  const twin = await createCompany(s.ivan.token, s.ivan.workspaceId, { ...FIRMA_A, name: 'Близнак ЕООД' });
  await row.getByRole('button', { name: T.accept, exact: true }).click();
  await expect(toast(page, T.eikInWorkspace)).toBeVisible();
  await expect(row).toBeVisible();
  await query('update app.companies set eik = $2 where id = $1', [twin, '175074752']); // the twin gets another ЕИК

  // К18: „Приеми“: the row goes, the toast, I stay on „Табло“ and the company is in the list.
  await row.getByRole('button', { name: T.accept, exact: true }).click();
  await expect(toast(page, T.accepted('Фирма А ЕООД'))).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(page).toHaveURL(web('/'));
  await expect(page.getByRole('main').getByRole('link', { name: /Фирма А ЕООД/ })).toBeVisible();
  expect((await transfersOf(s.firmaA))[0]?.id).toBe(idA);

  // К18: „Откажи“: the toast and the row goes.
  await requested(s.maria.token, s.firmaB, s.ivan.email);
  await page.reload();
  const rowB = requestRow(page, 'Фирма Б ООД', 'Кантора А');
  await rowB.getByRole('button', { name: T.decline, exact: true }).click();
  await expect(toast(page, T.declined)).toBeVisible();
  await expect(rowB).toHaveCount(0);
  expect((await transfersOf(s.firmaB))[0]?.status).toBe('declined');

  // К17: without a pending request there is no row and no empty place.
  await expect(page.locator('[data-slot="card"]', { hasText: 'Заявка за преместване' })).toHaveCount(0);
  const heading = await bottomOf(page.getByRole('main').getByRole('searchbox'));
  const first = (await page.getByRole('main').getByRole('list').first().boundingBox())?.y ?? 0;
  expect(first - heading).toBeLessThan(48); // "празно място не остава": the list right under the search
});

test('К17: a member of А and a member of the third workspace see no row on „Табло“', async ({ page, kantora }) => {
  const s = await seedThree(kantora);
  await requested(s.maria.token, s.firmaA, s.ivan.email);
  await inBrowser(page, s.petar);
  await expect(page.getByRole('main').getByRole('link', { name: /Фирма А ЕООД/ })).toBeVisible();
  await expect(page.getByText(/Заявка за преместване/)).toHaveCount(0); // К4, К17
  expect(await orangeIn(page)).toEqual(['Добави фирма']);
});
