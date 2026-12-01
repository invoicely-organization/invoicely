// INV-94 К1: the local stack that `pnpm e2e` starts: Supabase with Postgres and Auth (and its mailbox), the migrations
// and roles as the api runs them at start (INV-76), the api and the web built from the code, the fake VIES. These
// framework specs run in the same Playwright run as e2e/scenarios/ (contract: `pnpm e2e` runs e2e/scenarios/ and
// e2e/framework/), never against staging.
import { expect, loginForm, test } from '../support/test';
import { anonKey, apiUrl, isLocal, mailUrl, supabaseUrl, viesUrl, web, webUrl } from '../support/env';
import { query } from '../support/db';

test.skip(!isLocal, 'local stack only');

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

test('К1: the stack runs on this machine: web, api, Supabase, the mailbox and the fake VIES', async () => {
  for (const [name, url] of [
    ['web', webUrl()],
    ['api', apiUrl()],
    ['Supabase', supabaseUrl()],
    ['mailbox', mailUrl()],
    ['fake VIES', viesUrl()],
  ]) {
    expect(url, `${name} is not on this machine`).toMatch(LOCAL); // К1: "локалния стек, който самият прогон вдига"
  }
});

test('К1: Supabase Auth of the stack answers', async () => {
  const res = await fetch(`${supabaseUrl()}/auth/v1/health`, { headers: { apikey: anonKey() } });
  expect(res.status).toBe(200); // К1: "Supabase с Postgres и Auth"
});

test('К1: the migrations and roles are in the stack database, and the api is ready on it', async () => {
  const tables = await query<{ t: string | null }>(
    "select to_regclass(x) :: text as t from unnest(array['app.users', 'app.workspaces', 'app.workspace_members', 'app.audit_log']) x",
  );
  expect(tables.map((r) => r.t)).toEqual(['app.users', 'app.workspaces', 'app.workspace_members', 'app.audit_log']); // К1: "миграциите"
  const roles = await query<{ rolname: string }>(
    "select rolname from pg_roles where rolname in ('app_owner', 'app_api', 'app_worker', 'audit_writer') order by rolname",
  );
  expect(roles.map((r) => r.rolname)).toEqual(['app_api', 'app_owner', 'app_worker', 'audit_writer']); // INV-76 roles
  const ready = await fetch(`${apiUrl()}/health/ready`);
  expect(ready.status).toBe(200); // the api answers with the database (CLAUDE.md: /health/ready 200 while the db answers)
});

test('К1: the built web serves the login', async ({ page }) => {
  await page.goto(web('/'));
  await expect(loginForm(page).login).toBeVisible(); // К1: "api и web, построени от кода"; INV-68 К1
});
