// The seed of staging: the test account gets one workspace, "Тестово пространство", with two companies. Run after a
// deploy with `pnpm seed:staging`; running it again changes nothing.
//
// It goes through the product, as the account itself would: a login to Supabase Auth, then GET /api/v1/me (the first
// request creates the user, his workspace and the membership in one transaction) and, when the name is another one,
// PATCH /api/v1/workspaces/{workspaceId}; then POST /api/v1/workspaces/{workspaceId}/companies for each company, and a
// company that is already there (409) is left as it is. So the seed needs no database password.
//
// What it reads: STAGING_TEST_EMAIL, STAGING_TEST_PASSWORD, STAGING_SUPABASE_URL and STAGING_SUPABASE_PUBLISHABLE_KEY
// (the public key of the staging project, Project Settings → API Keys) from the environment, else from
// ~/.invoicely/staging-test.env; STAGING_API_URL, else the api of README "Staging". Without them it says what is
// missing and ends with 0. The email and the password never reach the output.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const say = (line) => process.stdout.write(`${line}\n`);

const WORKSPACE_NAME = 'Тестово пространство';
// One company registered for VAT and one without, so both kinds of invoice can be tried. Made-up ЕИК with a valid check
// digit.
const COMPANIES = [
  {
    eik: '203456783', name: 'Фирма А ЕООД', vatNumber: 'BG203456783', vatRegisteredFrom: '2024-03-01',
    street: 'ул. „Тестова“', streetNo: '1', city: 'София', postalCode: '1000', region: 'София-град', country: 'BG',
    phone: '+359 2 000 0000', email: 'office@firma-a.test', startDate: '2026-09-01',
  },
  {
    eik: '204561239', name: 'Фирма Б ООД', street: 'бул. „Примерен“', streetNo: '25', city: 'Пловдив',
    postalCode: '4000', region: 'Пловдив', country: 'BG', phone: '+359 32 000 000', email: 'office@firma-b.test',
    startDate: '2026-11-01',
  },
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
  return JSON.parse(text);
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
  throw new Error(`the api of staging did not answer GET /health in ${WAKE_MS / 60_000} minutes`);
}

async function main() {
  const file = readAccountFile();
  const get = (name) => process.env[name]?.trim() || file[name];
  const need = ['STAGING_TEST_EMAIL', 'STAGING_TEST_PASSWORD', 'STAGING_SUPABASE_URL', 'STAGING_SUPABASE_PUBLISHABLE_KEY'];
  const missing = need.filter((n) => !get(n));
  if (missing.length > 0) {
    say(`Seed-ът на staging е прескочен: липсват ${missing.join(', ')}.`);
    return 0;
  }
  const apiUrl = (get('STAGING_API_URL') ?? STAGING_API_DEFAULT).replace(/\/$/, '');
  const supabaseUrl = get('STAGING_SUPABASE_URL').replace(/\/$/, '');
  const key = get('STAGING_SUPABASE_PUBLISHABLE_KEY');

  const login = await json(
    await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ email: get('STAGING_TEST_EMAIL'), password: get('STAGING_TEST_PASSWORD') }),
    }),
    'the login of the test account to Supabase Auth',
  );
  const headers = { authorization: `Bearer ${login.access_token}`, 'content-type': 'application/json' };

  await wake(apiUrl);
  const me = await json(await fetch(`${apiUrl}/api/v1/me`, { headers }), 'GET /api/v1/me');
  const ws = me.workspaces?.[0];
  if (!ws) throw new Error('GET /api/v1/me gave no workspace');
  if (ws.name === WORKSPACE_NAME) {
    say(`Тестовият акаунт вече е в „${WORKSPACE_NAME}“.`);
  } else {
    const current = await json(await fetch(`${apiUrl}/api/v1/workspaces/${ws.id}`, { headers }), 'GET /api/v1/workspaces');
    await json(
      await fetch(`${apiUrl}/api/v1/workspaces/${ws.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: WORKSPACE_NAME, version: current.version }),
      }),
      'PATCH /api/v1/workspaces',
    );
    say(`Тестовият акаунт е в „${WORKSPACE_NAME}“.`);
  }

  // A company already in the workspace (by ЕИК) stays as it is. A repeated POST would only replay the stored answer of
  // its Idempotency-Key, so the list is read first.
  const { items: existing } = await json(
    await fetch(`${apiUrl}/api/v1/workspaces/${ws.id}/companies`, { headers }),
    'GET /api/v1/workspaces/{id}/companies',
  );
  const existingEiks = new Set(existing.map((c) => c.eik));
  for (const company of COMPANIES) {
    if (existingEiks.has(company.eik)) {
      say(`„${company.name}“ вече е в пространството.`);
      continue;
    }
    const res = await fetch(`${apiUrl}/api/v1/workspaces/${ws.id}/companies`, {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': `seed-staging-${ws.id}-${company.eik}` },
      body: JSON.stringify(company),
    });
    if (res.status === 409) {
      say(`„${company.name}“ вече е в пространството.`);
      continue;
    }
    await json(res, `POST /api/v1/workspaces/{id}/companies (${company.name})`);
    say(`„${company.name}“ е добавена.`);
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    say(`Seed-ът на staging не мина: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
