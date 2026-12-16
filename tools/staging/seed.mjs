// The seed of staging: the world of the prototype of „Вход, фирми и достъп“ (spec INV-246), so every scenario of the
// sector can be tried. Run after a deploy with `pnpm seed:staging`; running it again changes nothing.
//
//   Йоан: his workspace with „Фючър Екс ЕООД“ and „Дими Консулт ООД“; Мария is in it with all companies.
//   Мария: her workspace „Счетоводна кантора Петрова“ with six companies; Елена is in it with all companies and Петър
//     with „Петров Строй ЕООД“ only.
//   Елена, Петър, Георги: each also has his own workspace, empty.
//   Георги: a pending invitation from Мария for „Ален Мак АД“.
//   Ива: a confirmed account and nothing else; her first login makes her own empty workspace (the first company).
//
// It goes through the product, as the people would: a login to Supabase Auth, GET /api/v1/me (the first one creates the
// user and his own workspace), the companies, the invitations, and each invitation accepted with the login of the
// invited person. Only an account that is missing, or cannot log in with the password, goes through the admin API of
// Supabase Auth: it is created (or fixed) confirmed, because „Confirm email“ is on in the staging project. So the seed
// needs no database password, and the secret key only when an account has to be made.
//
// What it reads, from the environment, else from ~/.invoicely/staging-test.env:
//   STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY: the Auth of the project (Project Settings → API Keys).
//   STAGING_TEST_PASSWORD: the password of every person of the seed.
//   STAGING_SUPABASE_SECRET_KEY: the secret key, only when an account has to be created or fixed.
//   STAGING_API_URL: the api; else the api of README "Staging".
// Without the first three it says what is missing and ends with 0. The password and the keys never reach the output.
// Pointed at a local stack: STAGING_SUPABASE_URL=http://127.0.0.1:54321, STAGING_API_URL=http://localhost:3000 and the
// keys of `supabase status`.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const say = (line) => process.stdout.write(`${line}\n`);

// The people of the prototype (prototype-store.ts), on the reserved domain .test, so no mail reaches anyone.
const PEOPLE = {
  yoan: { fullName: 'Йоан Димитров', email: 'yoan@futurex.test' },
  maria: { fullName: 'Мария Петрова', email: 'maria@petrova-acc.test' },
  elena: { fullName: 'Елена Колева', email: 'elena@petrova-acc.test' },
  petar: { fullName: 'Петър Иванов', email: 'petar@petrovstroy.test' },
  georgi: { fullName: 'Георги Стоянов', email: 'georgi@alenmak.test' },
  iva: { fullName: 'Ива Николова', email: 'iva@nikolova.test' },
};
const MARIAS_WORKSPACE = 'Счетоводна кантора Петрова';
// The companies of the prototype, with made-up ЕИК with a valid check digit.
const company = (name, eik, city) => ({ name, eik, city, country: 'BG', startDate: '2026-09-01' });
const YOANS_COMPANIES = [
  company('Фючър Екс ЕООД', '206123451', 'София'),
  company('Дими Консулт ООД', '205987658', 'Пловдив'),
];
const MARIAS_COMPANIES = [
  company('Бяла Роза ЕООД', '131234568', 'Казанлък'),
  company('Транс Карго ООД', '102345672', 'Бургас'),
  company('Пекарна Славейков ЕТ', '040567898', 'София'),
  company('Петров Строй ЕООД', '203456790', 'Варна'),
  company('Ален Мак АД', '121987650', 'София'),
  company('Медика Плюс ООД', '204111224', 'Русе'),
];
const STAGING_API_DEFAULT = 'https://invoicely-api-maco.onrender.com';
const WAKE_MS = 3 * 60_000;

function readAccountFile() {
  const file = join(homedir(), '.invoicely', 'staging-test.env');
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(?:export\s+)?(STAGING_[A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

async function json(res, what) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return text === '' ? null : JSON.parse(text);
}

// The free plan of Render sleeps: the first request may wait about a minute (README "Staging").
async function wake(apiUrl) {
  const deadline = Date.now() + WAKE_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${apiUrl}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(3000);
  }
  throw new Error(`the api did not answer GET /health in ${WAKE_MS / 60_000} minutes`);
}

// Supabase Auth: the login of a person, and the admin API for an account that cannot log in.
function auth({ supabaseUrl, publishableKey, secretKey, password }) {
  async function login(person) {
    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email: person.email, password }),
    });
    if (res.status === 400) return null;
    return (await json(res, `the login of ${person.email}`)).access_token;
  }

  async function admin(method, path, body) {
    if (!secretKey) throw new Error('an account has to be created or fixed: STAGING_SUPABASE_SECRET_KEY is missing');
    const res = await fetch(`${supabaseUrl}/auth/v1/admin${path}`, {
      method,
      headers: { apikey: secretKey, authorization: `Bearer ${secretKey}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return json(res, `${method} /auth/v1/admin${path}`);
  }

  async function findAccount(email) {
    for (let page = 1; ; page += 1) {
      const { users } = await admin('GET', `/users?page=${page}&per_page=1000`);
      const found = users.find((u) => u.email?.toLowerCase() === email);
      if (found || users.length < 1000) return found;
    }
  }

  // A confirmed account with the password and the name of the person, then his login.
  return async function sessionOf(person) {
    const token = await login(person);
    if (token) return token;
    const account = { password, email_confirm: true, user_metadata: { full_name: person.fullName } };
    const existing = await findAccount(person.email);
    if (existing) {
      await admin('PUT', `/users/${existing.id}`, account);
      say(`Акаунтът на ${person.fullName} е потвърден с паролата на seed-а.`);
    } else {
      await admin('POST', '/users', { email: person.email, ...account });
      say(`Акаунтът на ${person.fullName} е създаден.`);
    }
    const again = await login(person);
    if (!again) throw new Error(`${person.email} cannot log in after the admin API`);
    return again;
  };
}

function api(apiUrl, token) {
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const call = async (method, path, body, extra = {}) =>
    json(
      await fetch(`${apiUrl}/api/v1${path}`, {
        method,
        headers: { ...headers, ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      `${method} ${path}`,
    );
  return {
    get: (path) => call('GET', path),
    patch: (path, body) => call('PATCH', path, body),
    delete: (path) => call('DELETE', path),
    post: (path, body, key = randomUUID()) => call('POST', path, body, { 'Idempotency-Key': key }),
  };
}

async function ownWorkspace(person) {
  const me = await person.api.get('/me');
  const ws = me.workspaces.find((w) => w.own);
  if (!ws) throw new Error(`GET /me of ${person.email} gave no own workspace`);
  return ws;
}

async function rename(person, ws, name) {
  if (ws.name === name) return;
  const { version } = await person.api.get(`/workspaces/${ws.id}`);
  await person.api.patch(`/workspaces/${ws.id}`, { name, version });
  say(`Пространството на ${person.fullName} е „${name}“.`);
}

// The companies of the workspace, by ЕИК; a company already there stays as it is. Returns their ids by name.
async function ensureCompanies(manager, wsId, companies) {
  const path = `/workspaces/${wsId}/companies`;
  const { items } = await manager.api.get(path);
  const byEik = new Map(items.map((c) => [c.eik, c.id]));
  const ids = new Map();
  for (const c of companies) {
    let id = byEik.get(c.eik);
    if (!id) {
      ({ id } = await manager.api.post(path, c, `seed-staging-${wsId}-${c.eik}`));
      say(`„${c.name}“ е добавена.`);
    }
    ids.set(c.name, id);
  }
  return ids;
}

const sameScope = (invitation, companyIds) =>
  companyIds === 'all'
    ? invitation.allCompanies
    : !invitation.allCompanies && [...invitation.companyIds].sort().join() === [...companyIds].sort().join();

// The person in the workspace with the companies (`'all'` or ids), through an invitation of the manager accepted by the
// person. A member already there stays as he is. An open invitation of an earlier run is cancelled first: its link was
// shown once and is gone.
async function ensureMember(manager, wsId, person, companyIds) {
  const { items: members } = await manager.api.get(`/workspaces/${wsId}/members`);
  if (members.some((m) => m.email.toLowerCase() === person.email)) return;
  await cancelOpen(manager, wsId, person);
  const link = await invite(manager, wsId, person, companyIds);
  const token = link.split('/invitations/')[1];
  await person.api.post(`/invitations/${token}/accept`, {});
  say(`${person.fullName} прие поканата на ${manager.fullName}.`);
}

async function cancelOpen(manager, wsId, person, keep = () => false) {
  const { items } = await manager.api.get(`/workspaces/${wsId}/invitations`);
  let kept = false;
  for (const i of items.filter((x) => x.email.toLowerCase() === person.email)) {
    if (!kept && keep(i)) kept = true;
    else await manager.api.delete(`/workspaces/${wsId}/invitations/${i.id}`);
  }
  return kept;
}

async function invite(manager, wsId, person, companyIds) {
  const all = companyIds === 'all';
  const created = await manager.api.post(`/workspaces/${wsId}/invitations`, {
    email: person.email,
    allCompanies: all,
    companyIds: all ? [] : companyIds,
  });
  return created.link;
}

async function main() {
  const file = readAccountFile();
  const get = (name) => process.env[name]?.trim() || file[name];
  const need = ['STAGING_SUPABASE_URL', 'STAGING_SUPABASE_PUBLISHABLE_KEY', 'STAGING_TEST_PASSWORD'];
  const missing = need.filter((n) => !get(n));
  if (missing.length > 0) {
    say(`Seed-ът на staging е прескочен: липсват ${missing.join(', ')}.`);
    return 0;
  }
  const apiUrl = (get('STAGING_API_URL') ?? STAGING_API_DEFAULT).replace(/\/$/, '');
  const sessionOf = auth({
    supabaseUrl: get('STAGING_SUPABASE_URL').replace(/\/$/, ''),
    publishableKey: get('STAGING_SUPABASE_PUBLISHABLE_KEY'),
    secretKey: get('STAGING_SUPABASE_SECRET_KEY'),
    password: get('STAGING_TEST_PASSWORD'),
  });

  const people = {};
  for (const [key, person] of Object.entries(PEOPLE)) {
    people[key] = { ...person, api: api(apiUrl, await sessionOf(person)) };
  }
  const { yoan, maria, elena, petar, georgi } = people;
  await wake(apiUrl);

  // Ива stays without a request to the api: no user and no workspace until her first login.
  const yoansWs = await ownWorkspace(yoan);
  const mariasWs = await ownWorkspace(maria);
  for (const p of [elena, petar, georgi]) await ownWorkspace(p);

  await rename(maria, mariasWs, MARIAS_WORKSPACE);
  await ensureCompanies(yoan, yoansWs.id, YOANS_COMPANIES);
  const marias = await ensureCompanies(maria, mariasWs.id, MARIAS_COMPANIES);

  await ensureMember(yoan, yoansWs.id, maria, 'all');
  await ensureMember(maria, mariasWs.id, elena, 'all');
  await ensureMember(maria, mariasWs.id, petar, [marias.get('Петров Строй ЕООД')]);

  // Георги: a pending invitation. A member already (he accepted it) or an open one for „Ален Мак АД“ stays.
  const alenMak = [marias.get('Ален Мак АД')];
  const { items: members } = await maria.api.get(`/workspaces/${mariasWs.id}/members`);
  if (members.some((m) => m.email.toLowerCase() === georgi.email)) {
    say(`${georgi.fullName} вече е приел поканата.`);
  } else if (await cancelOpen(maria, mariasWs.id, georgi, (i) => sameScope(i, alenMak))) {
    say(`Поканата за ${georgi.fullName} чака. Линкът се показа при създаването; нов: „Отмени“ в „Хора и достъп“ и пак seed.`);
  } else {
    const link = await invite(maria, mariasWs.id, georgi, alenMak);
    say(`Поканата за ${georgi.fullName} до „Ален Мак АД“ чака: ${link}`);
  }
  say('Светът на прототипа е на мястото си.');
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    say(`Seed-ът на staging не мина: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
