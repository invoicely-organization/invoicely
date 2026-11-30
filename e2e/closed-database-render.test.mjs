// INV-76 К15: "Когато отворя render.yaml, тогава api е на безплатния план, pre-deploy команда няма, връзката към базата
// е през session pooler-а на порт 5432, а новите тайни са sync: false. README изброява всяка тайна и откъде се взима. В
// repo-то няма парола на роля или адрес на базата с парола."
// Какво: "Тайните са точно две, sync: false в render.yaml: MIGRATIONS_DATABASE_URL (ролята app_owner, за миграциите) и
// DATABASE_URL (ролята app_api, за заявките). README ги изброява и казва откъде се взимат."
// Agent notes: session pooler aws-0-eu-central-1.pooler.supabase.com:5432; the role passwords come from Render's env.
// The URLs themselves are secrets, so the pooler and the port can only be said in render.yaml as text (a comment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'invoicely-api';
const DB_SECRETS = ['MIGRATIONS_DATABASE_URL', 'DATABASE_URL']; // Какво: "Тайните са точно две"

const readText = (rel) => readFileSync(join(root, rel), 'utf8');

async function parseYaml(text) {
  for (const [name, parse] of [
    ['yaml', (m) => m.parse],
    ['js-yaml', (m) => m.load ?? m.default?.load],
  ]) {
    try {
      const mod = await import(name);
      return parse(mod.default && !mod.parse && !mod.load ? mod.default : mod)(text);
    } catch (e) {
      if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    }
  }
  assert.fail('no YAML parser for render.yaml');
}

async function apiService() {
  const bp = await parseYaml(readText('render.yaml'));
  const api = (bp.services ?? []).find((s) => s.name === API);
  assert.ok(api, `render.yaml has no service ${API}`);
  return api;
}

test('К15: in render.yaml the api is on the free plan and has no pre-deploy command', async () => {
  const api = await apiService();
  assert.equal(api.plan, 'free'); // К15 "api е на безплатния план"
  assert.equal(api.preDeployCommand, undefined); // К15 "pre-deploy команда няма"
});

test('К15: in render.yaml MIGRATIONS_DATABASE_URL and DATABASE_URL of the api are sync: false, without a value', async () => {
  const api = await apiService();
  for (const key of DB_SECRETS) {
    const v = (api.envVars ?? []).find((e) => e.key === key);
    assert.ok(v, `render.yaml gives the api no ${key}`); // Какво: the two secrets
    assert.equal(v.sync, false, `${key} is not sync: false`); // К15 "новите тайни са sync: false"
    assert.equal(v.value, undefined, `${key} has a value in render.yaml`); // К15: no address with a password in the repo
  }
});

test('К15: render.yaml says that the api reaches the database through the session pooler on port 5432', () => {
  const text = readText('render.yaml');
  // К15 "връзката към базата е през session pooler-а на порт 5432"
  assert.match(text, /session pooler/i);
  assert.match(text, /5432/);
});

test('К15: README lists every secret of render.yaml and where each comes from', async () => {
  const readme = readText('README.md');
  const bp = await parseYaml(readText('render.yaml'));
  const secrets = (bp.services ?? []).flatMap((s) => (s.envVars ?? []).filter((e) => e.sync === false).map((e) => e.key));
  for (const key of DB_SECRETS) assert.ok(secrets.includes(key), `${key} is not a secret in render.yaml`);
  for (const key of secrets) assert.ok(readme.includes(key), `README does not list the secret ${key}`); // К15 "README изброява всяка тайна"
  // К15 "и откъде се взима": the two database secrets are the URLs of the roles app_owner and app_api through the
  // session pooler of Supabase (Какво, Agent notes).
  for (const word of ['app_owner', 'app_api', 'pooler']) assert.ok(readme.includes(word), `README does not say ${word} for the database secrets`);
});

test('К15: no file of the repo holds a role password or a database address with a password', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.startsWith('fixtures/etalons/') && existsSync(join(root, f)) && statSync(join(root, f)).isFile());
  // postgres://user:password@host or a libpq password key with a real value; placeholders like <парола>,
  // [YOUR-PASSWORD] or ${...} are allowed, as README may show the shape of the address.
  const urlWithPassword = /postgres(?:ql)?:\/\/[^\s:@/'"`]+:([^\s@'"`]+)@/g;
  const dsnPassword = /\bpassword=([^\s'"`&;]+)/gi;
  const placeholder = (p) => /^[<[{$*]|password|парола|xxx/i.test(p);
  const found = [];
  for (const f of files) {
    if (statSync(join(root, f)).size > 2_000_000) continue;
    const text = readFileSync(join(root, f), 'utf8');
    if (text.includes('\u0000')) continue;
    for (const re of [urlWithPassword, dsnPassword]) {
      for (const m of text.matchAll(re)) if (!placeholder(m[1])) found.push(`${f}: ${m[0]}`);
    }
  }
  assert.deepEqual(found, []); // К15 "В repo-то няма парола на роля или адрес на базата с парола"
});
