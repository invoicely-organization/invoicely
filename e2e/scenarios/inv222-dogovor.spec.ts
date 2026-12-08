// INV-222 "Договор: 14-те адреса от първия етап влизат в регистъра": the 14 routes of the first stage answer as before
// the move (the status, the body, the refusals) and every answer passes the schema of its route of packages/shared
// (`expectContract`, the check `expectMatchesContract` of the api uses). No browser: the screens are the scenarios of
// К1, which run unchanged. The local stack only.
import { randomUUID } from 'node:crypto';
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { accessToken } from '../support/registration';
import { call, companiesOf, createCompany, FIRMA_A, FIRMA_B, type Answer } from '../support/companies';
import { expectContract } from '../support/counterparties';
import { waitOpen, findingsOf } from '../support/findings';
import { invitationsFor, membershipsOf, personWithoutWorkspace, tokenFor, tokenOf, workspacesCreatedBy } from '../support/team';
import type { Kantora, KantoraOptions } from '../support/kantora';

test.skip(!isLocal, 'local stack only');

const MARIA = { name: 'Кантора А', fullName: 'Мария Тестова', emailLocal: 'maria', emailDomain: 'kantora-a.test' };
const IVAN = { name: 'Кантора Б', fullName: 'Иван Тестов', emailLocal: 'ivan', emailDomain: 'kantora-b.test' };
// Фирма Б ООД without city and postal code: the check "липсващи данни за фактура" gives it a finding (INV-84).
const FIRMA_B_NO_CITY = { ...FIRMA_B, city: undefined, postalCode: undefined };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const NO_WORKSPACE_ACCESS = { error: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази кантора' } };
const NO_COMPANY_ACCESS = { error: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' } };
const NO_KEY = { error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Липсва ключ за повторение (Idempotency-Key)' } };

type KantoraFixture = (o?: KantoraOptions) => Promise<Kantora>;

const key = (value: string = randomUUID()): Record<string, string> => ({ 'Idempotency-Key': value });
const fieldOf = (a: Answer, name: string): unknown => (a.body as Record<string, unknown> | null)?.[name];
const itemsOf = (a: Answer): Record<string, unknown>[] => (fieldOf(a, 'items') as Record<string, unknown>[] | undefined) ?? [];
const fieldsOf = (a: Answer): unknown => (a.body as { error?: { details?: { fields?: unknown } } } | null)?.error?.details?.fields;

async function maria(kantora: KantoraFixture) {
  const k = await kantora(MARIA);
  return { ...k, token: await accessToken(k.email, k.password) };
}

test('К2: the routes of the workspace answer with the same status and body, by their schemas of the registry', async ({ kantora }) => {
  const m = await maria(kantora);

  const me = await call(m.token, 'GET', '/me');
  expect(me.status).toBe(200);
  expectContract('getMe', me);
  expect(me.body).toEqual({
    id: m.userId,
    email: m.email,
    fullName: 'Мария Тестова',
    workspaces: [{ id: m.workspaceId, name: 'Кантора А', role: 'workspace_owner' }],
  });

  const got = await call(m.token, 'GET', `/workspaces/${m.workspaceId}`);
  expect(got.status).toBe(200);
  expectContract('getWorkspace', got);
  expect(got.body).toEqual({
    id: m.workspaceId,
    name: 'Кантора А',
    version: 1,
    updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    updatedBy: { id: m.userId, fullName: 'Мария Тестова' },
  });

  const renamed = await call(m.token, 'PATCH', `/workspaces/${m.workspaceId}`, { name: '  Кантора А и синове  ', version: 1 });
  expect(renamed.status).toBe(200);
  expectContract('renameWorkspace', renamed);
  expect(renamed.body).toMatchObject({ id: m.workspaceId, name: 'Кантора А и синове', version: 2 });

  // An old version is still 409 VERSION_CONFLICT with the workspace as it is now.
  const stale = await call(m.token, 'PATCH', `/workspaces/${m.workspaceId}`, { name: 'Друго', version: 1 });
  expect(stale.status).toBe(409);
  expectContract('renameWorkspace', stale);
  expect(stale.body).toMatchObject({ error: { code: 'VERSION_CONFLICT', details: { current: { name: 'Кантора А и синове', version: 2 } } } });
});

test('К2: the routes of the team answer with the same status and body, by their schemas of the registry', async ({ kantora }) => {
  const m = await maria(kantora);
  const georgi = await personWithoutWorkspace('Георги Тестов', 'georgi');
  const path = `/workspaces/${m.workspaceId}`;

  const members = await call(m.token, 'GET', `${path}/members`);
  expect(members.status).toBe(200);
  expectContract('listMembers', members);
  expect(members.body).toEqual({
    items: [{ userId: m.userId, fullName: 'Мария Тестова', email: m.email, role: 'workspace_owner', isCreator: true, canRemove: false }],
  });

  const created = await call(m.token, 'POST', `${path}/invitations`, { email: `  ${georgi.email}  ` }, key());
  expect(created.status).toBe(201);
  expectContract('createInvitation', created);
  expect(created.body).toEqual({
    id: expect.stringMatching(UUID),
    email: georgi.email,
    role: 'accountant',
    expiresAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    link: expect.stringContaining('/invitations/'),
  });
  const invitationId = String(fieldOf(created, 'id'));

  const pending = await call(m.token, 'GET', `${path}/invitations`);
  expect(pending.status).toBe(200);
  expectContract('listInvitations', pending);
  expect(pending.body).toEqual({
    items: [{ id: invitationId, email: georgi.email, role: 'accountant', expiresAt: fieldOf(created, 'expiresAt') }],
  });

  const cancelled = await call(m.token, 'DELETE', `${path}/invitations/${invitationId}`);
  expect(cancelled.status).toBe(204);
  expectContract('cancelInvitation', { status: 204, body: undefined });
  expect(cancelled.body).toBeNull(); // no body
  expect(itemsOf(await call(m.token, 'GET', `${path}/invitations`))).toEqual([]);

  // A second invitation, accepted by Георги: 200 with the workspace and the role.
  const second = await call(m.token, 'POST', `${path}/invitations`, { email: georgi.email }, key());
  const georgiToken = await tokenFor(georgi);
  const accepted = await call(georgiToken, 'POST', `/invitations/${encodeURIComponent(tokenOf(String(fieldOf(second, 'link'))))}/accept`, undefined, key());
  expect(accepted.status).toBe(200);
  expectContract('acceptInvitation', accepted);
  expect(accepted.body).toEqual({ workspaceId: m.workspaceId, role: 'accountant' });

  // The same link again: 409 with the code of the team, now a code of the contract.
  const again = await call(georgiToken, 'POST', `/invitations/${encodeURIComponent(tokenOf(String(fieldOf(second, 'link'))))}/accept`, undefined, key());
  expect(again.status).toBe(409);
  expectContract('acceptInvitation', again);
  expect(again.body).toEqual({ error: { code: 'INVITATION_UNAVAILABLE', message: 'Поканата вече е използвана' } });

  const removed = await call(m.token, 'DELETE', `${path}/members/${georgi.userId}`);
  expect(removed.status).toBe(204);
  expect(removed.body).toBeNull();
  expect(itemsOf(await call(m.token, 'GET', `${path}/members`)).map((i) => i['userId'])).toEqual([m.userId]);

  // The creator may not leave while he is the last member: 409 CANNOT_LEAVE, as before.
  const leave = await call(m.token, 'DELETE', `${path}/members/${m.userId}`);
  expect(leave.status).toBe(409);
  expectContract('removeMember', leave);
  expect(leave.body).toEqual({ error: { code: 'CANNOT_LEAVE', message: 'Ти си последният член на кантората и не можеш да я напуснеш.' } });
});

test('К2: the routes of a company answer with the same status and body, by their schemas of the registry', async ({ kantora }) => {
  const m = await maria(kantora);

  const created = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, FIRMA_A, key());
  expect(created.status).toBe(201);
  expectContract('createCompany', created);
  const company = {
    id: expect.stringMatching(UUID),
    workspaceId: m.workspaceId,
    eik: FIRMA_A.eik,
    name: 'Фирма А ЕООД',
    vatNumber: `BG${FIRMA_A.eik}`,
    vatRegisteredFrom: '2024-03-01',
    street: 'ул. „Тестова“',
    streetNo: '1',
    city: 'София',
    postalCode: '1000',
    region: 'София-град',
    country: 'BG',
    phone: '+359 2 000 0000',
    email: 'office@firma-a.test',
    hasEmployees: true,
    startDate: '2026-09-01',
    registeredOn: null,
    startDateLocked: false,
    version: 1,
    role: 'accountant',
    updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    updatedBy: { id: m.userId, fullName: 'Мария Тестова' },
  };
  expect(created.body).toEqual(company);
  const id = String(fieldOf(created, 'id'));

  const got = await call(m.token, 'GET', `/companies/${id}`);
  expect(got.status).toBe(200);
  expectContract('getCompany', got);
  expect(got.body).toEqual({ ...company, id });

  // A PATCH changes only what it sends; spaces go, an empty text is null, the VAT number is upper case without spaces.
  const patched = await call(m.token, 'PATCH', `/companies/${id}`, { phone: '  +359 2 000 0001 ', region: '  ', version: 1 });
  expect(patched.status).toBe(200);
  expectContract('updateCompany', patched);
  expect(patched.body).toMatchObject({ id, phone: '+359 2 000 0001', region: null, city: 'София', version: 2 });

  // The same ЕИК again: 409 with the company for the link, now a code of the contract.
  const twice = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, FIRMA_A, key());
  expect(twice.status).toBe(409);
  expectContract('createCompany', twice);
  expect(twice.body).toEqual({ error: { code: 'COMPANY_ALREADY_IN_WORKSPACE', message: 'Фирмата вече е в кантората', details: { companyId: id } } });

  const invalid = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, { ...FIRMA_B, eik: '175074753', name: ' ' }, key());
  expect(invalid.status).toBe(400);
  expectContract('createCompany', invalid);
  expect(fieldsOf(invalid)).toEqual([
    { path: 'eik', code: 'custom', message: 'Невалиден ЕИК' },
    { path: 'name', code: 'REQUIRED', message: 'Задължително поле' },
  ]);
});

test('К2: the routes of the findings answer with the same status and body, by their schemas of the registry', async ({ kantora }) => {
  test.setTimeout(180_000);
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_B_NO_CITY);
  const open = await waitOpen(id);

  const list = await call(m.token, 'GET', `/companies/${id}/findings`);
  expect(list.status).toBe(200);
  expectContract('listFindings', list);
  expect(list.body).toEqual({
    items: [
      {
        id: open.id,
        checkCode: 'company.missing-invoice-data',
        severity: 'warning',
        source: 'rule',
        status: 'open',
        message: 'Липсват данни за фактура: град, пощенски код',
        details: expect.any(Object),
        entityType: 'company',
        entityId: id,
        period: null,
        version: open.version,
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        updatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      },
    ],
    nextCursor: null,
  });

  const noReason = await call(m.token, 'POST', `/companies/${id}/findings/${open.id}/dismiss`, { reason: '   ', version: open.version }, key());
  expect(noReason.status).toBe(400);
  expectContract('dismissFinding', noReason);
  expect(fieldsOf(noReason)).toEqual([{ path: 'reason', code: 'REQUIRED', message: 'Задължително поле' }]);

  const dismissed = await call(m.token, 'POST', `/companies/${id}/findings/${open.id}/dismiss`, { reason: 'Фирмата няма офис', version: open.version }, key());
  expect(dismissed.status).toBe(200);
  expectContract('dismissFinding', dismissed);
  expect(dismissed.body).toMatchObject({ id: open.id, status: 'dismissed', version: open.version + 1 });
  expect((await call(m.token, 'GET', `/companies/${id}/findings`)).body).toEqual({ items: [], nextCursor: null });
});

test('К3: an invitation for "не-е-имейл" and a workspace renamed to an empty name are 400 VALIDATION_FAILED with the same details.fields', async ({ kantora }) => {
  const m = await maria(kantora);

  const invite = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/invitations`, { email: 'не-е-имейл' }, key());
  expect(invite.status).toBe(400);
  expectContract('createInvitation', invite);
  expect(invite.body).toEqual({
    error: {
      code: 'VALIDATION_FAILED',
      message: 'Има грешки във формата',
      details: { fields: [{ path: 'email', code: 'custom', message: 'Невалиден имейл' }] },
    },
  });
  expect(await invitationsFor(m.workspaceId, 'не-е-имейл')).toEqual([]);

  for (const name of ['', '   ']) {
    const rename = await call(m.token, 'PATCH', `/workspaces/${m.workspaceId}`, { name, version: 1 });
    expect(rename.status).toBe(400);
    expectContract('renameWorkspace', rename);
    expect(rename.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Има грешки във формата',
        details: { fields: [{ path: 'name', code: 'REQUIRED', message: 'Задължително поле' }] },
      },
    });
  }
  expect(fieldOf(await call(m.token, 'GET', `/workspaces/${m.workspaceId}`), 'name')).toBe('Кантора А');
});

test('К4: without an access each of the routes is 403 with the same body', async ({ kantora }) => {
  test.setTimeout(180_000);
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_B_NO_CITY);
  const finding = await waitOpen(id);
  const k = await kantora(IVAN);
  const ivan = await accessToken(k.email, k.password);
  const w = `/workspaces/${m.workspaceId}`;
  const c = `/companies/${id}`;

  const ofWorkspace: readonly [string, string, string, unknown?][] = [
    ['getWorkspace', 'GET', w],
    ['renameWorkspace', 'PATCH', w, { name: 'Чужда', version: 1 }],
    ['listMembers', 'GET', `${w}/members`],
    ['removeMember', 'DELETE', `${w}/members/${m.userId}`],
    ['listInvitations', 'GET', `${w}/invitations`],
    ['createInvitation', 'POST', `${w}/invitations`, { email: 'kolega@kantora-b.test' }],
    ['cancelInvitation', 'DELETE', `${w}/invitations/${randomUUID()}`],
    ['createCompany', 'POST', `${w}/companies`, FIRMA_A],
  ];
  for (const [name, method, path, body] of ofWorkspace) {
    const r = await call(ivan, method, path, body, method === 'POST' ? key() : {});
    expect(r.status, `${method} ${path}`).toBe(403);
    expectContract(name, r);
    expect(r.body, `${method} ${path}`).toEqual(NO_WORKSPACE_ACCESS);
  }

  const ofCompany: readonly [string, string, string, unknown?][] = [
    ['getCompany', 'GET', c],
    ['updateCompany', 'PATCH', c, { phone: '+359 2 000 0009', version: 1 }],
    ['listFindings', 'GET', `${c}/findings`],
    ['dismissFinding', 'POST', `${c}/findings/${finding.id}/dismiss`, { reason: 'Наред е', version: finding.version }],
  ];
  for (const [name, method, path, body] of ofCompany) {
    const r = await call(ivan, method, path, body, method === 'POST' ? key() : {});
    expect(r.status, `${method} ${path}`).toBe(403);
    expectContract(name, r);
    expect(r.body, `${method} ${path}`).toEqual(NO_COMPANY_ACCESS);
  }

  // Nothing of Мария changed.
  expect(await companiesOf(m.workspaceId)).toHaveLength(1);
  expect((await findingsOf(id)).map((f) => f.status)).toEqual(['open']);
  expect(await invitationsFor(m.workspaceId, 'kolega@kantora-b.test')).toEqual([]);
});

test('К5: without Idempotency-Key the four routes that ask for it answer with the same refusal and write nothing', async ({ kantora }) => {
  test.setTimeout(180_000);
  const m = await maria(kantora);
  const id = await createCompany(m.token, m.workspaceId, FIRMA_B_NO_CITY);
  const finding = await waitOpen(id);
  const georgi = await personWithoutWorkspace('Георги Тестов', 'georgi');
  const invitation = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/invitations`, { email: georgi.email }, key());

  const withoutKey: readonly [string, string, unknown?, string?][] = [
    ['createInvitation', `/workspaces/${m.workspaceId}/invitations`, { email: 'kolega@kantora-a.test' }],
    ['createCompany', `/workspaces/${m.workspaceId}/companies`, FIRMA_A],
    ['dismissFinding', `/companies/${id}/findings/${finding.id}/dismiss`, { reason: 'Наред е', version: finding.version }],
    ['acceptInvitation', `/invitations/${encodeURIComponent(tokenOf(String(fieldOf(invitation, 'link'))))}/accept`, undefined, await tokenFor(georgi)],
  ];
  for (const [name, path, body, token] of withoutKey) {
    const r = await call(token ?? m.token, 'POST', path, body);
    expect(r.status, path).toBe(400);
    expectContract(name, r);
    expect(r.body, path).toEqual(NO_KEY);
  }
  expect(await invitationsFor(m.workspaceId, 'kolega@kantora-a.test')).toEqual([]);
  expect(await companiesOf(m.workspaceId)).toHaveLength(1);
  expect((await findingsOf(id)).map((f) => f.status)).toEqual(['open']);
  expect(await membershipsOf(georgi.userId)).toEqual([]);
});

test('К5: the same Idempotency-Key twice gives the same answer and one record', async ({ kantora }) => {
  test.setTimeout(180_000);
  const m = await maria(kantora);

  // A company: the second answer is the first one, and the workspace has one company.
  const companyKey = randomUUID();
  const first = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, FIRMA_B_NO_CITY, key(companyKey));
  const second = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, FIRMA_B_NO_CITY, key(companyKey));
  expect(first.status).toBe(201);
  expect(second.status).toBe(201);
  expect(second.body).toEqual(first.body);
  expect(await companiesOf(m.workspaceId)).toHaveLength(1);
  // The same key with another body is still 409 IDEMPOTENCY_KEY_REUSED.
  const other = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/companies`, FIRMA_A, key(companyKey));
  expect(other.status).toBe(409);
  expectContract('createCompany', other);
  expect((other.body as { error: { code: string } }).error.code).toBe('IDEMPOTENCY_KEY_REUSED');

  // A dismissal: the second answer is the first one, and the finding is dismissed once.
  const id = String(fieldOf(first, 'id'));
  const finding = await waitOpen(id);
  const dismissKey = randomUUID();
  const body = { reason: 'Фирмата няма офис', version: finding.version };
  const d1 = await call(m.token, 'POST', `/companies/${id}/findings/${finding.id}/dismiss`, body, key(dismissKey));
  const d2 = await call(m.token, 'POST', `/companies/${id}/findings/${finding.id}/dismiss`, body, key(dismissKey));
  expect(d1.status).toBe(200);
  expect(d2.status).toBe(200);
  expect(d2.body).toEqual(d1.body);
  expect((await findingsOf(id)).map((f) => [f.status, f.version])).toEqual([['dismissed', finding.version + 1]]);

  // An invitation: its link is shown once, so the same key again is the same refusal as before, and one invitation.
  const inviteKey = randomUUID();
  const i1 = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/invitations`, { email: 'kolega@kantora-a.test' }, key(inviteKey));
  const i2 = await call(m.token, 'POST', `/workspaces/${m.workspaceId}/invitations`, { email: 'kolega@kantora-a.test' }, key(inviteKey));
  expect(i1.status).toBe(201);
  expect(i2.status).toBe(409);
  expectContract('createInvitation', i2);
  expect(i2.body).toEqual({
    error: {
      code: 'IDEMPOTENCY_KEY_REUSED',
      message: 'Тази покана вече е създадена. Линкът се показва само веднъж; ако го нямаш, отмени поканата и покани пак.',
    },
  });
  expect(await invitationsFor(m.workspaceId, 'kolega@kantora-a.test')).toHaveLength(1);
});

test('К8: the first GET /me after the registration creates the user, the workspace and the owner, by the schema of the registry', async () => {
  const person = await personWithoutWorkspace('Мария Тестова', 'maria', 'kantora-a.test');
  expect(await workspacesCreatedBy(person.userId)).toBe(0);

  const me = await call(await tokenFor(person), 'GET', '/me');
  expect(me.status).toBe(200);
  expectContract('getMe', me);
  expect(me.body).toEqual({
    id: person.userId,
    email: person.email,
    fullName: 'Мария Тестова',
    workspaces: [{ id: expect.stringMatching(UUID), name: 'Мария Тестова', role: 'workspace_owner' }],
  });
  expect(await workspacesCreatedBy(person.userId)).toBe(1);
  expect((await membershipsOf(person.userId)).map((r) => r.role)).toEqual(['workspace_owner']);

  // The second one creates nothing more.
  expect((await call(await tokenFor(person), 'GET', '/me')).body).toEqual(me.body);
  expect(await workspacesCreatedBy(person.userId)).toBe(1);
});
