// INV-68: login and the empty company list. This file: К10, the API side of the login.
// К10: "Когато заявка към защитен маршрут на API дойде без токен, с изтекъл токен или с токен с чужд подпис, тогава
// отговорът е 401. С токена от входа отговорът е 200."
// ADR-002 §13: the JWT from Supabase Auth is checked in the API with Supabase's public keys (JWKS).
// Agent notes (proposal): the protected route is GET /api/v1/me, with only the user's id and email.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - the api reads the Supabase project address from SUPABASE_URL and takes the public keys from
//   `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (Supabase's JWKS endpoint);
// - a token from the login is an ES256 JWT as Supabase issues it: iss `${SUPABASE_URL}/auth/v1`, aud `authenticated`,
//   sub the user id, email, role `authenticated`.
// The test serves a fake Supabase JWKS on a local port, builds the api into a temp folder (so it never races the
// other e2e files that build apps/api/dist) and starts it with node, as the image does (ADR-013).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

const { fetch } = globalThis;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apiDir = join(root, 'apps/api');

// A made-up accountant of the staging kind (Agent notes: "измислени данни").
const USER_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const USER_EMAIL = 'maria.georgieva@kantora-stoyanovi.bg';
const KID = 'invoicely-probe68-key-1';

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function signJwt(payload, privateKey, kid = KID) {
  const head = b64url({ alg: 'ES256', typ: 'JWT', kid });
  const body = b64url(payload);
  const sig = sign('sha256', Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${sig.toString('base64url')}`;
}

function claims(issuer, { iat, exp }) {
  return {
    iss: issuer,
    sub: USER_ID,
    aud: 'authenticated',
    exp,
    iat,
    email: USER_EMAIL,
    phone: '',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: 'password', timestamp: iat }],
    session_id: randomUUID(),
    is_anonymous: false,
  };
}

async function freePort() {
  return new Promise((res, rej) => {
    const srv = createNetServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });
}

describe('К10: the protected API route GET /api/v1/me and the Supabase JWT', () => {
  const supabaseKeys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const foreignKeys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  let jwks;
  let supabaseUrl;
  let issuer;
  let api;
  let apiUrl;
  let out = '';
  let buildDir;
  let jwksRequests = 0;

  before(async () => {
    buildDir = mkdtempSync(join(tmpdir(), 'invoicely-inv68-api-'));
    execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.build.json', '--outDir', buildDir], {
      cwd: apiDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300_000,
    });
    assert.ok(existsSync(join(buildDir, 'main.js')), 'the api build has no main.js');

    // The fake Supabase project: only the JWKS endpoint.
    jwks = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/auth/v1/.well-known/jwks.json') {
        jwksRequests += 1;
        const jwk = supabaseKeys.publicKey.export({ format: 'jwk' });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig', key_ops: ['verify'] }] }));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end('{}');
    });
    await new Promise((res, rej) => {
      jwks.once('error', rej);
      jwks.listen(0, '127.0.0.1', res);
    });
    supabaseUrl = `http://127.0.0.1:${jwks.address().port}`;
    issuer = `${supabaseUrl}/auth/v1`;

    const port = await freePort();
    apiUrl = `http://127.0.0.1:${port}`;
    api = spawn('node', [join(buildDir, 'main.js')], {
      cwd: apiDir,
      detached: true,
      // NODE_PATH: the build is outside apps/api, so its packages resolve from apps/api/node_modules.
      env: { ...process.env, NODE_PATH: join(apiDir, 'node_modules'), PORT: String(port), SUPABASE_URL: supabaseUrl, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    api.stdout.on('data', (d) => (out += d));
    api.stderr.on('data', (d) => (out += d));
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && api.exitCode === null) {
      try {
        await fetch(`${apiUrl}/health`);
        return;
      } catch {
        await sleep(300);
      }
    }
    assert.fail(`the api did not start with SUPABASE_URL=${supabaseUrl}; it printed:\n${out.slice(-3000)}`);
  }, { timeout: 400_000 });

  after(() => {
    if (api) {
      try {
        process.kill(-api.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
    jwks?.close();
    if (buildDir) rmSync(buildDir, { recursive: true, force: true });
  });

  const me = (headers = {}) => fetch(`${apiUrl}/api/v1/me`, { headers });
  const now = () => Math.floor(Date.now() / 1000);

  test('К10: GET /api/v1/me without a token is 401', async () => {
    const r = await me();
    assert.equal(r.status, 401); // К10: "без токен ... 401"
  });

  test('К10: GET /api/v1/me with a malformed bearer token is 401', async () => {
    const r = await me({ Authorization: 'Bearer ne-e-token' });
    assert.equal(r.status, 401); // К10: a request without a (valid) token is 401
  });

  test('К10: GET /api/v1/me with an expired token is 401', async () => {
    const t = now();
    const token = signJwt(claims(issuer, { iat: t - 7200, exp: t - 3600 }), supabaseKeys.privateKey);
    const r = await me({ Authorization: `Bearer ${token}` });
    assert.equal(r.status, 401); // К10: "с изтекъл токен ... 401"
  });

  test('К10: GET /api/v1/me with a token signed by a foreign key under the Supabase kid is 401', async () => {
    const t = now();
    const token = signJwt(claims(issuer, { iat: t, exp: t + 3600 }), foreignKeys.privateKey, KID);
    const r = await me({ Authorization: `Bearer ${token}` });
    assert.equal(r.status, 401); // К10: "с токен с чужд подпис ... 401"
  });

  test('К10: GET /api/v1/me with a token signed by a foreign key with an unknown kid is 401', async () => {
    const t = now();
    const token = signJwt(claims(issuer, { iat: t, exp: t + 3600 }), foreignKeys.privateKey, 'chuzhd-klyuch-1');
    const r = await me({ Authorization: `Bearer ${token}` });
    assert.equal(r.status, 401); // К10: "с токен с чужд подпис ... 401"
  });

  test('К10: GET /api/v1/me with the token from the login (signed by a Supabase JWKS key) is 200', async () => {
    const t = now();
    const token = signJwt(claims(issuer, { iat: t, exp: t + 3600 }), supabaseKeys.privateKey);
    const r = await me({ Authorization: `Bearer ${token}` });
    assert.equal(r.status, 200, `body: ${await r.clone().text()}`); // К10: "С токена от входа отговорът е 200"
    assert.ok(jwksRequests > 0, 'the api never fetched the Supabase JWKS'); // ADR-002 §13: checked with the JWKS
  });

  test('К10 (Agent notes): GET /api/v1/me returns the id and the email of the user from the token', async () => {
    const t = now();
    const token = signJwt(claims(issuer, { iat: t, exp: t + 3600 }), supabaseKeys.privateKey);
    const r = await me({ Authorization: `Bearer ${token}` });
    assert.equal(r.status, 200); // К10
    const body = await r.json();
    assert.equal(body.id, USER_ID); // Agent notes: "GET /api/v1/me само с id и имейл на потребителя"; sub of the token
    assert.equal(body.email, USER_EMAIL); // Agent notes: the same; email of the token
  });
});
