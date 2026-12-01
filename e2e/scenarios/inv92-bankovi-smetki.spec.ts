// INV-92 "Банковите сметки на фирмата": one test per criterion against the local stack (the api and web of the PR,
// Supabase Auth, the database). К17 is the scenarios S-09 (s09-bankovi-smetki.spec.ts), S-06 step 4
// (s06-chuzhda-kantora.inv-92.spec.ts) and S-18 step 4 (s18-odit.inv-92.spec.ts). The IBAN rules as pure functions are in
// packages/shared/src/api/bank-accounts.test.ts; the look of the section (К18–К21) in jsdom is in
// apps/web/src/screens/company-card/bank-accounts-section.test.tsx. The contract these tests assume is at the top of
// e2e/support/bank-accounts.ts.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, loggedIn, logIn, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { inTx, query } from '../support/db';
import { accessToken } from '../support/registration';
import type { LoginCredentials } from '../support/kantora';
import { addColleague, C, call, createCompany, errorCode, FIRMA_A, FIRMA_V } from '../support/companies';
import { accountRow, chartPath } from '../support/periods';
import {
  accountRowOf, addOnScreen, B, bankAccountsOf, bankAccountsPath, createBankAccount, currencyBox, deleteBankAccount,
  dialog, field, IBAN, listBankAccounts, openAddDialog, patchBankAccount, postBankAccount, section, subaccountsOf,
  typeIban,
} from '../support/bank-accounts';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };

type KantoraFixture = (o: typeof MARIA) => Promise<{ email: string; password: string; workspaceId: string; userId: string; fullName: string; workspaceName: string }>;

// Мария with Фирма А ЕООД, without bank accounts (the data of S-09).
async function mariaWithFirmaA(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  const token = await accessToken(k.email, k.password);
  const companyId = await createCompany(token, k.workspaceId, FIRMA_A);
  return { ...k, token, companyId };
}

async function openCard(page: Page, who: LoginCredentials, companyId: string): Promise<void> {
  await page.goto(web('/'));
  await logIn(page, who);
  await expect(loggedIn(page)).toBeVisible();
  await page.goto(web(`/c/${companyId}`));
  await expect(section(page)).toBeVisible();
}

test('К1: the card of Фирма А without bank accounts says „Още няма банкови сметки“ and has „Добави сметка“', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  await expect(section(page).getByText(B.empty, { exact: true })).toBeVisible(); // К1
  await expect(section(page).getByRole('button', { name: B.add, exact: true })).toBeVisible(); // К1
  expect(await listBankAccounts(m.token, m.companyId)).toEqual([]);
});

test('К2: BG21STSA93000012345679 gives „Невалиден IBAN“ under the field and „Запиши“ is not active; the api refuses it too', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  const d = await openAddDialog(page);
  await typeIban(d, IBAN.dskOneDigitChanged);
  await expect(d.getByText(B.invalidIban, { exact: true })).toBeVisible(); // К2
  await expect(d.getByRole('button', { name: B.save, exact: true })).toBeDisabled(); // К2

  const r = await postBankAccount(m.token, m.companyId, { iban: IBAN.dskOneDigitChanged, bankName: B.dsk });
  expect(r.status).toBe(400);
  expect(r.body).toMatchObject({ error: { code: 'VALIDATION_FAILED', details: { fields: [{ path: 'iban', message: B.invalidIban }] } } });
  expect(await bankAccountsOf(m.companyId)).toEqual([]);
});

test('К3: BG21STSA93000012345678 fills „Банка“ with „Банка ДСК“ and „Валута“ is EUR; typed with spaces and small letters it gives the same', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  for (const typed of [IBAN.dsk, IBAN.dskTyped]) {
    const d = await openAddDialog(page);
    await typeIban(d, typed);
    await expect(field(d, B.bank)).toHaveValue(B.dsk); // К3
    await expect(currencyBox(d)).toContainText('EUR'); // К3
    await expect(d.getByText(B.invalidIban, { exact: true })).toHaveCount(0);
    await d.getByRole('button', { name: B.cancel, exact: true }).click();
    await expect(d).toHaveCount(0);
  }
  const saved = await createBankAccount(m.token, m.companyId, { iban: IBAN.dskTyped, bankName: B.dsk });
  expect(saved).toMatchObject({ iban: IBAN.dsk, bankCode: 'STSA', currency: 'EUR' }); // К3: the same IBAN, EUR
});

test('К4: the first account is in the list with IBAN, bank, currency and „по подразбиране“; the next one is not the default', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  await addOnScreen(page, IBAN.dsk);
  const first = accountRowOf(page, IBAN.dsk);
  await expect(first).toBeVisible();
  await expect(first.getByText(B.subtitle(B.dsk, 'EUR'), { exact: true })).toBeVisible(); // К4: bank and currency
  await expect(first.getByText(B.isDefault, { exact: true })).toBeVisible(); // К4

  const second = await createBankAccount(m.token, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  expect(second.isDefault).toBe(false); // К4: "Всяка следваща сметка не е по подразбиране"
  await page.reload();
  await expect(accountRowOf(page, IBAN.unicredit).getByText(B.isDefault, { exact: true })).toHaveCount(0);
  expect((await bankAccountsOf(m.companyId)).map((a) => a.isDefault)).toEqual([true, false]);
});

test('К5: an account in EUR gets 503.1 „Банка ДСК …5678“ with the code by НАП and the kind of 503; one in USD gets one on 504', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const eur = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const usd = await createBankAccount(m.token, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  const parents = await query<{ code: string; accountType: string; napAccountCode: string; analytics: string }>(
    `select code, account_type as "accountType", nap_account_code as "napAccountCode", analytics
       from app.chart_accounts where company_id = $1 and code in ('503', '504') order by code`,
    [m.companyId],
  );
  const subs = await subaccountsOf(m.companyId);
  expect(subs.map((s) => ({ code: s.code, name: s.name, parentCode: s.parentCode }))).toEqual([
    { code: '503.1', name: B.subaccount(B.dsk, IBAN.dsk), parentCode: '503' }, // К5: 503.1 „Банка ДСК …5678“
    { code: '504.1', name: B.subaccount(B.unicredit, IBAN.unicredit), parentCode: '504' }, // К5: USD on 504
  ]);
  for (const s of subs) {
    const parent = parents.find((p) => p.code === s.parentCode);
    expect(s).toMatchObject({ accountType: parent?.accountType, napAccountCode: parent?.napAccountCode, analytics: parent?.analytics }); // ADR-012 §1
  }
  expect(eur.chartAccountId).toBe(subs[0]?.id); // К5: "сметката сочи към нея"
  expect(usd.chartAccountId).toBe(subs[1]?.id);

  await openCard(page, m, m.companyId);
  await page.goto(web(chartPath(m.companyId)));
  await expect(accountRow(page, '503.1', B.subaccount(B.dsk, IBAN.dsk))).toBeVisible(); // К5 on „Сметкоплан“
  await expect(accountRow(page, '504.1', B.subaccount(B.unicredit, IBAN.unicredit))).toBeVisible();
});

test('К6: making the second account the default takes it from the first; two such requests at once leave exactly one', async ({ kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const b = await createBankAccount(m.token, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  const c = await createBankAccount(m.token, m.companyId, { iban: IBAN.german, bankName: 'Deutsche Bank' });

  const r = await patchBankAccount(m.token, m.companyId, b.id, { isDefault: true, version: b.version });
  expect(r.status).toBe(200);
  const now = await listBankAccounts(m.token, m.companyId);
  expect(now.find((x) => x.id === a.id)?.isDefault).toBe(false); // К6: "първата вече не е"
  expect(now.find((x) => x.id === b.id)?.isDefault).toBe(true);

  for (let round = 0; round < 3; round += 1) {
    const fresh = await listBankAccounts(m.token, m.companyId);
    const notDefault = fresh.filter((x) => !x.isDefault);
    const answers = await Promise.all(
      notDefault.map((x) => patchBankAccount(m.token, m.companyId, x.id, { isDefault: true, version: x.version })),
    );
    for (const ans of answers) expect([200, 409]).toContain(ans.status);
    const rows = await bankAccountsOf(m.companyId);
    expect(rows.filter((x) => x.isDefault)).toHaveLength(1); // К6: "винаги е точно една"
  }
  expect((await bankAccountsOf(m.companyId)).map((x) => x.id).sort()).toEqual([a.id, b.id, c.id].sort());
});

test('К7: an IBAN already in the company gives „Тази сметка вече е добавена“ and no second account', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const again = await postBankAccount(m.token, m.companyId, { iban: IBAN.dskTyped, bankName: B.dsk });
  expect(again.status).toBe(409);
  expect(errorCode(again)).toBe('BANK_ACCOUNT_EXISTS');
  expect(again.body).toMatchObject({ error: { message: B.exists } });

  await openCard(page, m, m.companyId);
  await addOnScreen(page, IBAN.dsk);
  const d = dialog(page);
  await expect(d.getByText(B.exists, { exact: true }).first()).toBeVisible(); // К7
  expect(await bankAccountsOf(m.companyId)).toHaveLength(1); // К7: "втора сметка не се създава"
  expect(await subaccountsOf(m.companyId)).toHaveLength(1);
});

test('К8: a new name of the bank of the second account stays after a reload and is in the name of its sub-account', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  await createBankAccount(m.token, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  await openCard(page, m, m.companyId);
  await accountRowOf(page, IBAN.unicredit).getByRole('button', { name: B.edit, exact: true }).click();
  const d = dialog(page, B.editTitle);
  await field(d, B.bank).fill('УниКредит Булбанк, клон Варна');
  await d.getByRole('button', { name: B.save, exact: true }).click();
  await expect(d).toHaveCount(0);
  await page.reload();
  await expect(accountRowOf(page, IBAN.unicredit).getByText(B.subtitle('УниКредит Булбанк, клон Варна', 'USD'), { exact: true })).toBeVisible(); // К8
  const subs = await subaccountsOf(m.companyId);
  expect(subs.find((s) => s.code === '504.1')?.name).toBe(B.subaccount('УниКредит Булбанк, клон Варна', IBAN.unicredit)); // К8
});

test('К9: a saved account shows IBAN and currency read only, and a PATCH with another IBAN or currency is 422', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  await openCard(page, m, m.companyId);
  await accountRowOf(page, IBAN.dsk).getByRole('button', { name: B.edit, exact: true }).click();
  const d = dialog(page, B.editTitle);
  await expect(field(d, B.iban)).not.toBeEditable(); // К9
  await expect(field(d, B.iban)).toHaveValue(B.grouped(IBAN.dsk));
  await expect(field(d, B.currency)).not.toBeEditable(); // К9
  await expect(field(d, B.currency)).toHaveValue('EUR');
  await expect(field(d, B.bank)).toBeEditable();

  for (const body of [{ iban: IBAN.unicredit }, { currency: 'USD' }]) {
    const r = await patchBankAccount(m.token, m.companyId, a.id, { ...body, version: a.version });
    expect(r.status).toBe(422); // К9
    expect(errorCode(r)).toBe('BANK_ACCOUNT_FIELD_LOCKED');
  }
  expect((await bankAccountsOf(m.companyId))[0]).toMatchObject({ iban: IBAN.dsk, currency: 'EUR' });
  const same = await patchBankAccount(m.token, m.companyId, a.id, { iban: IBAN.dskTyped, currency: 'EUR', version: a.version });
  expect(same.status).toBe(200); // the same IBAN and currency change nothing
});

test('К10: removing the default makes the oldest of the others the default and takes its sub-account from „Сметкоплан“', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const b = await createBankAccount(m.token, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit, currency: 'USD' });
  const c = await createBankAccount(m.token, m.companyId, { iban: IBAN.german, bankName: 'Deutsche Bank' });

  await openCard(page, m, m.companyId);
  await accountRowOf(page, IBAN.dsk).getByRole('button', { name: B.remove, exact: true }).click();
  const confirm = dialog(page, B.confirm(IBAN.dsk));
  await expect(confirm).toBeVisible(); // К10: the question
  await expect(confirm.getByText(B.confirmDetail, { exact: true })).toBeVisible(); // К10
  await confirm.getByRole('button', { name: B.remove, exact: true }).click();
  // The open dialog hides the list from the accessibility tree, so wait for it to close and for the toast.
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText(B.removed(IBAN.dsk), { exact: true })).toBeVisible();
  await expect(accountRowOf(page, IBAN.dsk)).toHaveCount(0);

  const rows = await bankAccountsOf(m.companyId);
  expect(rows.map((r) => r.id)).toEqual([b.id, c.id]);
  expect(rows.find((r) => r.id === b.id)?.isDefault).toBe(true); // К10: "по подразбиране става най-старата"
  expect(rows.find((r) => r.id === c.id)?.isDefault).toBe(false);
  const subs = await subaccountsOf(m.companyId);
  expect(subs.map((s) => s.id)).not.toContain(a.chartAccountId); // К10: "подсметката на махнатата я няма"
  await page.goto(web(chartPath(m.companyId)));
  await expect(accountRow(page, '504.1', B.subaccount(B.unicredit, IBAN.unicredit))).toBeVisible();
  await expect(page.getByText(B.subaccount(B.dsk, IBAN.dsk), { exact: true })).toHaveCount(0); // К10
});

test('К10: the database lets the api delete a sub-account of a bank account, never 503 or 504 (ADR-003 §9)', async ({ kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const deleted = await inTx(async (c) => {
    await c.query('set local role app_api');
    await c.query("select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true)", [m.userId, m.companyId]);
    const parents = await c.query("delete from app.chart_accounts where company_id = $1 and code in ('503', '504') returning code", [m.companyId]);
    return parents.rows;
  });
  expect(deleted).toEqual([]); // the RESTRICTIVE policy: no parent, no delete
  expect((await subaccountsOf(m.companyId)).map((s) => s.id)).toEqual([a.chartAccountId]);
});

test('К11: a foreign IBAN and a Bulgarian one with an unknown bank pass, „Банка“ is empty and typed by hand; empty is „Задължително поле“', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  const d = await openAddDialog(page);
  await typeIban(d, IBAN.unknownBank);
  await expect(d.getByText(B.invalidIban, { exact: true })).toHaveCount(0); // К11: "проверката минава"
  await expect(field(d, B.bank)).toHaveValue(''); // К11
  await typeIban(d, IBAN.german);
  await expect(d.getByText(B.invalidIban, { exact: true })).toHaveCount(0);
  await expect(field(d, B.bank)).toHaveValue(''); // К11
  await d.getByRole('button', { name: B.save, exact: true }).click();
  await expect(d.getByText(B.required, { exact: true }).first()).toBeVisible(); // К11: "празно дава „Задължително поле“"
  await expect(d).toBeVisible();
  expect(await bankAccountsOf(m.companyId)).toEqual([]);
  await field(d, B.bank).fill('Deutsche Bank');
  await d.getByRole('button', { name: B.save, exact: true }).click();
  await expect(accountRowOf(page, IBAN.german)).toBeVisible();
  expect((await bankAccountsOf(m.companyId))[0]).toMatchObject({ iban: IBAN.german, bankName: 'Deutsche Bank', bankCode: null });
});

test('К12: when the sub-account cannot be made, the account is not saved either', async ({ kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  // The sub-account needs its parent 503; without it the creation of the sub-account fails inside the transaction.
  await query("update app.chart_accounts set code = '503-x' where company_id = $1 and code = '503'", [m.companyId]);
  const r = await postBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  expect(r.status).toBeGreaterThanOrEqual(500); // К12
  expect(await bankAccountsOf(m.companyId)).toEqual([]); // К12: "и сметката не се записва"
  expect(await query('select id from app.chart_accounts where company_id = $1 and parent_id is not null', [m.companyId])).toEqual([]);
});

test('К13: „Запиши“ twice quickly makes one account and one sub-account', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  const key = randomUUID();
  const body = { iban: IBAN.dsk, bankName: B.dsk };
  const [one, two] = await Promise.all([
    postBankAccount(m.token, m.companyId, body, key),
    postBankAccount(m.token, m.companyId, body, key),
  ]);
  expect([one.status, two.status]).toEqual([201, 201]);
  expect(one.body).toEqual(two.body); // К13: the same answer for the same key
  expect(await bankAccountsOf(m.companyId)).toHaveLength(1);
  expect(await subaccountsOf(m.companyId)).toHaveLength(1);

  await openCard(page, m, m.companyId);
  const d = await openAddDialog(page);
  await typeIban(d, IBAN.unicredit);
  await d.getByRole('button', { name: B.save, exact: true }).dblclick();
  await expect(accountRowOf(page, IBAN.unicredit)).toHaveCount(1);
  expect(await bankAccountsOf(m.companyId)).toHaveLength(2); // К13
  expect(await subaccountsOf(m.companyId)).toHaveLength(2);
});

test('К14: a colleague changed the account while I edit it: 409 VERSION_CONFLICT, the dialog says who and when, his change stays', async ({ page, kantora }) => {
  // The colleague is a member before the company is added, so he has an access to it (ADR-004 т. 3).
  const k = await kantora(MARIA);
  const georgi = await addColleague(k, 'Георги Тестов', 'georgi');
  const token = await accessToken(k.email, k.password);
  const m = { ...k, token, companyId: await createCompany(token, k.workspaceId, FIRMA_A) };
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  await openCard(page, m, m.companyId);
  await accountRowOf(page, IBAN.dsk).getByRole('button', { name: B.edit, exact: true }).click();
  const d = dialog(page, B.editTitle);
  await field(d, B.bank).fill('Банка ДСК, Мария');

  const his = await patchBankAccount(await accessToken(georgi.email, georgi.password), m.companyId, a.id, { bankName: 'Банка ДСК, Георги', version: a.version });
  expect(his.status).toBe(200);
  const stale = await patchBankAccount(m.token, m.companyId, a.id, { bankName: 'Банка ДСК, стара версия', version: a.version });
  expect(stale.status).toBe(409); // К14
  expect(errorCode(stale)).toBe('VERSION_CONFLICT');
  expect(stale.body).toMatchObject({ error: { details: { current: { bankName: 'Банка ДСК, Георги', updatedBy: { fullName: 'Георги Тестов' } } } } });

  await d.getByRole('button', { name: B.save, exact: true }).click();
  await expect(page.getByText(B.conflict('Георги Тестов'))).toBeVisible(); // К14
  expect((await bankAccountsOf(m.companyId))[0]?.bankName).toBe('Банка ДСК, Георги'); // К14: "неговата промяна не се губи"
});

test('К15: a user of another workspace sees „Нямаш достъп до тази фирма“ and GET bank-accounts answers 403', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  const ivan = await kantora(IVAN);
  const ivanToken = await accessToken(ivan.email, ivan.password);
  await createCompany(ivanToken, ivan.workspaceId, FIRMA_V);

  const r = await call(ivanToken, 'GET', bankAccountsPath(m.companyId));
  expect(r.status).toBe(403); // К15
  expect((await postBankAccount(ivanToken, m.companyId, { iban: IBAN.unicredit, bankName: B.unicredit })).status).toBe(403);
  const own = (await bankAccountsOf(m.companyId))[0];
  expect((await patchBankAccount(ivanToken, m.companyId, own?.id ?? '', { bankName: 'x', version: 1 })).status).toBe(403);
  expect((await deleteBankAccount(ivanToken, m.companyId, own?.id ?? '')).status).toBe(403);

  await page.goto(web('/'));
  await logIn(page, ivan);
  await expect(loggedIn(page)).toBeVisible();
  await page.goto(web(`/c/${m.companyId}`));
  await expect(page.getByText(C.noAccess, { exact: true })).toBeVisible(); // К15
  await expect(page.getByText(B.section, { exact: true })).toHaveCount(0);
  await expect(page.getByText(B.grouped(IBAN.dsk))).toHaveCount(0);
  expect(await bankAccountsOf(m.companyId)).toHaveLength(1);
});

test('К16: adding, changing and removing an account and making and removing its sub-account are in the audit: who, when, which fields', async ({ kantora, audit }) => {
  const m = await mariaWithFirmaA(kantora);
  const a = await createBankAccount(m.token, m.companyId, { iban: IBAN.dsk, bankName: B.dsk });
  expect((await patchBankAccount(m.token, m.companyId, a.id, { bankName: 'Банка ДСК ЕАД', version: a.version })).status).toBe(200);
  expect((await deleteBankAccount(m.token, m.companyId, a.id)).status).toBe(204);

  const rows = await audit.rows(m.workspaceId);
  const of = (table: string, id: string) => rows.filter((r) => r.tableName === table && r.rowId === id);
  const account = of('bank_accounts', a.id);
  const sub = of('chart_accounts', a.chartAccountId);
  expect(account.map((r) => r.action)).toEqual(['insert', 'update', 'delete']); // К16: add, change, remove
  expect(sub.map((r) => r.action)).toEqual(['insert', 'update', 'delete']); // К16: the sub-account made, renamed, removed
  const change = account[1]?.changes as Record<string, unknown> | undefined;
  expect(Object.keys(change ?? {})).toEqual(expect.arrayContaining(['bank_name', 'version'])); // К16: "кои полета"
  expect(change?.['bank_name']).toEqual([B.dsk, 'Банка ДСК ЕАД']);
  expect(account[0]?.changes).toMatchObject({ iban: IBAN.dsk, currency: 'EUR', is_default: true });
  for (const r of [...account, ...sub]) {
    expect(r.actorUserId).toBe(m.userId); // К16: "кой"
    expect(r.at).toMatch(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/); // К16: "кога"
    expect(r.companyId).toBe(m.companyId);
    expect(r.workspaceId).toBe(m.workspaceId);
  }
});

test('К19: „Добави сметка“ opens „Нова банкова сметка“ with „IBAN“, „Банка“, „Валута“; errors keep it open; „Отказ“ and Esc close it without a save', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  const d = await openAddDialog(page);
  const labels = await d.locator('label').allTextContents();
  expect(labels.filter((l) => [B.iban, B.bank, B.currency].includes(l.trim())).map((l) => l.trim())).toEqual([B.iban, B.bank, B.currency]); // К19: in this order
  await d.getByRole('button', { name: B.save, exact: true }).click();
  await expect(d.getByText(B.required, { exact: true }).first()).toBeVisible(); // К19: the errors under the fields
  await expect(d).toBeVisible(); // К19: the dialog stays open
  await typeIban(d, IBAN.dsk);
  await d.getByRole('button', { name: B.cancel, exact: true }).click();
  await expect(d).toHaveCount(0); // К19: „Отказ“ closes
  const again = await openAddDialog(page);
  await typeIban(again, IBAN.dsk);
  await page.keyboard.press('Escape');
  await expect(again).toHaveCount(0); // К19: Esc closes
  expect(await bankAccountsOf(m.companyId)).toEqual([]); // "без да записват"
});

test('К20, К21: the rows, „Направи по подразбиране“, „Промени“ and „Махни“ with their toasts, and I stay in „Банкови сметки“', async ({ page, kantora }) => {
  const m = await mariaWithFirmaA(kantora);
  await openCard(page, m, m.companyId);
  const card = page.url();

  await addOnScreen(page, IBAN.dsk);
  await expect(page.getByText(B.added(IBAN.dsk), { exact: true })).toBeVisible(); // К21
  await expect(dialog(page)).toHaveCount(0); // К21: the dialog closes
  await addOnScreen(page, IBAN.unicredit, { currency: 'USD' });
  await expect(page.getByText(B.added(IBAN.unicredit), { exact: true })).toBeVisible();

  const dsk = accountRowOf(page, IBAN.dsk);
  const uni = accountRowOf(page, IBAN.unicredit);
  await expect(dsk.getByText(B.grouped(IBAN.dsk), { exact: true })).toBeVisible(); // К20: the IBAN in groups of four
  await expect(dsk.getByText(B.subtitle(B.dsk, 'EUR'), { exact: true })).toBeVisible(); // К20
  await expect(dsk.getByRole('button', { name: B.makeDefault, exact: true })).toHaveCount(0); // К20: only on a non-default one
  await expect(uni.getByRole('button', { name: B.makeDefault, exact: true })).toBeVisible();

  await uni.getByRole('button', { name: B.makeDefault, exact: true }).click();
  await expect(page.getByText(B.nowDefault(IBAN.unicredit), { exact: true })).toBeVisible(); // К21
  await expect(uni.getByText(B.isDefault, { exact: true })).toBeVisible();
  await expect(dsk.getByText(B.isDefault, { exact: true })).toHaveCount(0); // К6

  await dsk.getByRole('button', { name: B.edit, exact: true }).click();
  const edit = dialog(page, B.editTitle); // К20: the same dialog with the title „Банкова сметка“
  await field(edit, B.bank).fill('Банка ДСК ЕАД');
  await edit.getByRole('button', { name: B.save, exact: true }).click();
  await expect(page.getByText(B.saved, { exact: true })).toBeVisible(); // К21

  await dsk.getByRole('button', { name: B.remove, exact: true }).click();
  const confirm = dialog(page, B.confirm(IBAN.dsk));
  await expect(confirm.getByRole('button', { name: B.cancel, exact: true })).toBeVisible(); // К20: „Махни“ и „Отказ“
  await confirm.getByRole('button', { name: B.remove, exact: true }).click();
  await expect(page.getByText(B.removed(IBAN.dsk), { exact: true })).toBeVisible(); // К21
  expect(page.url()).toBe(card); // К21: "оставам в раздела"
  await expect(section(page)).toBeVisible();

  await page.goto(web(chartPath(m.companyId)));
  await expect(accountRow(page, '504.1', B.subaccount(B.unicredit, IBAN.unicredit))).toBeVisible();
  await expect(page.getByText(B.subaccount('Банка ДСК ЕАД', IBAN.dsk))).toHaveCount(0);
});
