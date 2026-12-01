// INV-94 К8: a fresh workspace ("кантора") with its own user for every scenario: a user in Supabase Auth with a
// confirmed email, the workspace and the membership with role workspace_owner. Made-up data, emails on `.test`,
// different for every scenario and run, so the scenarios run in parallel and in any order.
import { randomBytes } from 'node:crypto';
import { inTx } from './db';
import { anonKey, runId, serviceKey, supabaseUrl } from './env';

// The email and password a scenario logs in with (not "Account": in the Речник that word is ChartAccount, INV-91 К4).
export interface LoginCredentials {
  email: string;
  password: string;
}

export interface Kantora extends LoginCredentials {
  userId: string;
  fullName: string;
  workspaceId: string;
  workspaceName: string;
}

export interface KantoraOptions {
  // The workspace name, e.g. "Тестова кантора", "Кантора А" (the doc's seeds).
  name?: string;
  // The person, e.g. "Мария Тестова".
  fullName?: string;
  // The local part and domain of the email: maria.r<run><n>@kantora-a.test
  emailLocal?: string;
  emailDomain?: string;
}

let counter = 0;

export function uniqueEmail(local = 'schetovoditel', domain = 'kantora-test.test'): string {
  counter += 1;
  const tail = `${randomBytes(3).toString('hex')}${counter}`;
  return `${local}.r${runId}${tail}@${domain}`.toLowerCase();
}

export function newPassword(): string {
  return `Zelena-Lipa-${randomBytes(5).toString('hex')}!7`;
}

function adminHeaders(): Record<string, string> {
  const key = serviceKey();
  const h: Record<string, string> = { apikey: key, 'content-type': 'application/json' };
  if (!key.startsWith('sb_')) h.authorization = `Bearer ${key}`;
  return h;
}

export interface AuthUser {
  id: string;
  email: string;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
}

async function json<T>(res: Response, what: string): Promise<T> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 500)}`);
  return JSON.parse(text) as T;
}

// The Auth admin API of the local Supabase (service role key).
export async function createAuthUser(email: string, password: string, fullName: string): Promise<AuthUser> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: fullName } }),
  });
  return json<AuthUser>(res, `creating the Auth user ${email}`);
}

export async function getAuthUser(id: string): Promise<AuthUser> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/admin/users/${id}`, { headers: adminHeaders() });
  return json<AuthUser>(res, `reading the Auth user ${id}`);
}

// A registration as the web makes it (public key); with email confirmations on, the user is not confirmed yet (К9).
export async function signUp(email: string, password: string, fullName: string): Promise<AuthUser> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: anonKey(), 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, data: { full_name: fullName } }),
  });
  const body = await json<AuthUser & { user?: AuthUser }>(res, `signing up ${email}`);
  return body.user ?? body;
}

export async function freshKantora(options: KantoraOptions = {}): Promise<Kantora> {
  const name = options.name ?? 'Тестова кантора';
  const fullName = options.fullName ?? 'Елица Тестова';
  const email = uniqueEmail(options.emailLocal, options.emailDomain);
  const password = newPassword();
  const user = await createAuthUser(email, password, fullName);
  const workspaceId = await inTx(async (c) => {
    await c.query('insert into app.users (id, created_by, email, full_name) values ($1, $1, $2, $3)', [user.id, email, fullName]);
    const ws = await c.query<{ id: string }>(
      'insert into app.workspaces (id, created_by, name) values (app.uuid_v7(), $1, $2) returning id',
      [user.id, name],
    );
    const id = ws.rows[0]?.id;
    if (!id) throw new Error('the workspace was not created');
    await c.query(
      "insert into app.workspace_members (id, created_by, workspace_id, user_id, role, all_companies) values (app.uuid_v7(), $1, $2, $1, 'workspace_owner', true)",
      [user.id, id],
    );
    return id;
  });
  return { userId: user.id, email, password, fullName, workspaceId, workspaceName: name };
}
