// The role check of the closed database (ADR-013 "Затворен Supabase" т. 6, ADR-003 §2), on a migrated database:
//   pnpm --filter @invoicely/db run check:roles
// with MIGRATIONS_DATABASE_URL (or DATABASE_URL) of the database to check. Exit code 0 when green; 1 with one line per
// violation (what and in which table or role) when red; 2 when the check could not run.
import pg from 'pg';
import type { Client } from 'pg';
import { REFERENCE_TABLES } from '../src/reference-tables.ts';

const OWNER = 'app_owner';
// audit_log and its monthly parts belong to audit_writer (ADR-003 §19); every other table to app_owner.
const AUDIT_WRITER = 'audit_writer';
const SUPABASE_CLIENT_ROLES = ['anon', 'authenticated'];
const APP_ROLES = ['app_api', 'app_worker'];
const TABLE_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];

interface TableRow {
  oid: string;
  name: string;
  owner: string;
  rls: boolean;
  force: boolean;
  policies: number;
  audit: boolean;
}

async function check(client: Client): Promise<string[]> {
  const violations: string[] = [];

  // public has no tables.
  const inPublic = await client.query<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`,
  );
  for (const { name } of inPublic.rows) violations.push(`public.${name}: a table in schema public (public has no tables)`);

  // Every table in app: ENABLE and FORCE RLS, at least one policy, owned by app_owner (audit_log: audit_writer).
  const tables = await client.query<TableRow>(
    `select c.oid::text as oid, c.relname as name, pg_get_userbyid(c.relowner) as owner,
            c.relrowsecurity as rls, c.relforcerowsecurity as force,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
            (c.relname = 'audit_log' or exists (
               select 1 from pg_inherits i join pg_class parent on parent.oid = i.inhparent
               where i.inhrelid = c.oid and parent.relname = 'audit_log' and parent.relnamespace = c.relnamespace)) as audit
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'app' and c.relkind in ('r', 'p') order by c.relname`,
  );
  for (const t of tables.rows) {
    if (!t.rls) violations.push(`app.${t.name}: row level security is not enabled`);
    if (!t.force) violations.push(`app.${t.name}: row level security is not FORCEd (ALTER TABLE ... FORCE ROW LEVEL SECURITY)`);
    if (t.policies === 0) violations.push(`app.${t.name}: the table has no policy`);
    const allowedOwner = t.audit ? AUDIT_WRITER : OWNER;
    if (t.owner !== allowedOwner) violations.push(`app.${t.name}: owned by role ${t.owner}; only ${allowedOwner} may own it`);
  }

  const existing = new Set(
    (await client.query<{ name: string }>(`select rolname as name from pg_roles`)).rows.map((r) => r.name),
  );

  // No policy is plain true; only a SELECT policy of a reference table, whose rows every company reads (ADR-006 §2).
  const openPolicies = await client.query<{ name: string; policy: string; cmd: string }>(
    `select tablename as name, policyname as policy, cmd from pg_policies
     where schemaname = 'app' and (btrim(coalesce(qual, '')) in ('true', '(true)') or btrim(coalesce(with_check, '')) in ('true', '(true)'))
     order by 1, 2`,
  );
  const reference = new Set<string>(REFERENCE_TABLES);
  for (const p of openPolicies.rows) {
    if (reference.has(p.name) && p.cmd === 'SELECT') continue;
    violations.push(`app.${p.name}: policy ${p.policy} is true (it returns every row)`);
  }

  // A reference table (src/reference-tables.ts): the guard trigger, the EXCLUDE against overlapping versions, and
  // nothing but SELECT for app_api and app_worker (ADR-006 §2; app.make_reference_table gives all three).
  for (const t of tables.rows.filter((x) => reference.has(x.name))) {
    const guard = await client.query<{ n: number }>(
      `select count(*)::int as n from pg_trigger
       where tgrelid = $1::oid and not tgisinternal and tgfoid = 'app.reference_row_guard()'::regprocedure`,
      [t.oid],
    );
    if ((guard.rows[0]?.n ?? 0) < 2) violations.push(`app.${t.name}: a reference table without the triggers of app.reference_row_guard()`);
    const exclusion = await client.query<{ n: number }>(
      `select count(*)::int as n from pg_constraint where conrelid = $1::oid and contype = 'x'`,
      [t.oid],
    );
    if ((exclusion.rows[0]?.n ?? 0) === 0) violations.push(`app.${t.name}: a reference table without the EXCLUDE against overlapping versions`);
    for (const role of APP_ROLES.filter((r) => existing.has(r))) {
      for (const priv of TABLE_PRIVILEGES.filter((p) => p !== 'SELECT')) {
        const r = await client.query<{ ok: boolean }>(`select has_table_privilege($1::name, $2::oid, $3::text) as ok`, [role, t.oid, priv]);
        if (r.rows[0]?.ok === true) violations.push(`app.${t.name}: role ${role} has ${priv} on a reference table (only SELECT)`);
      }
    }
  }

  // anon and authenticated have no right in app: the schema, its tables, their columns, its functions.
  for (const role of SUPABASE_CLIENT_ROLES.filter((r) => existing.has(r))) {
    for (const priv of ['USAGE', 'CREATE']) {
      const r = await client.query<{ ok: boolean }>(`select has_schema_privilege($1::name, 'app', $2::text) as ok`, [role, priv]);
      if (r.rows[0]?.ok === true) violations.push(`schema app: role ${role} has ${priv}`);
    }
    for (const t of tables.rows) {
      for (const priv of TABLE_PRIVILEGES) {
        const r = await client.query<{ ok: boolean }>(`select has_table_privilege($1::name, $2::oid, $3::text) as ok`, [role, t.oid, priv]);
        if (r.rows[0]?.ok === true) violations.push(`app.${t.name}: role ${role} has ${priv}`);
      }
      const col = await client.query<{ ok: boolean }>(
        `select has_any_column_privilege($1::name, $2::oid, 'SELECT, INSERT, UPDATE, REFERENCES') as ok`,
        [role, t.oid],
      );
      if (col.rows[0]?.ok === true) violations.push(`app.${t.name}: role ${role} has a right on its columns`);
    }
    const fns = await client.query<{ name: string }>(
      `select p.oid::regprocedure::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'app' and has_function_privilege($1::name, p.oid, 'EXECUTE') order by 1`,
      [role],
    );
    for (const f of fns.rows) violations.push(`function ${f.name}: role ${role} may execute it`);
  }

  // Only app_owner bypasses RLS: no other role that reaches schema app has BYPASSRLS (superusers are the platform's).
  const bypass = await client.query<{ name: string }>(
    `select rolname as name from pg_roles
     where rolbypassrls and not rolsuper and rolname <> $1
       and (has_schema_privilege(oid, 'app', 'USAGE') or has_schema_privilege(oid, 'app', 'CREATE'))
     order by 1`,
    [OWNER],
  );
  for (const { name } of bypass.rows) violations.push(`role ${name}: bypasses RLS (BYPASSRLS) and reaches schema app; only ${OWNER} may`);

  // app_api and app_worker have no right on audit_log or its parts: they cannot write, change, delete or read it.
  for (const role of APP_ROLES.filter((r) => existing.has(r))) {
    for (const t of tables.rows.filter((x) => x.audit)) {
      for (const priv of TABLE_PRIVILEGES) {
        const r = await client.query<{ ok: boolean }>(`select has_table_privilege($1::name, $2::oid, $3::text) as ok`, [role, t.oid, priv]);
        if (r.rows[0]?.ok === true) violations.push(`app.${t.name}: role ${role} has ${priv} on the audit log`);
      }
    }
  }

  return violations;
}

async function main(): Promise<number> {
  const url = process.env['MIGRATIONS_DATABASE_URL'] ?? process.env['DATABASE_URL'];
  if (url === undefined || url.trim() === '') {
    console.error('check:roles: set MIGRATIONS_DATABASE_URL (or DATABASE_URL) of the database to check');
    return 2;
  }
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    const violations = await check(client);
    if (violations.length === 0) {
      console.log('check:roles: green, no violation in schemas app and public');
      return 0;
    }
    console.error(`check:roles: red, ${violations.length} violation(s):`);
    for (const v of violations) console.error(`  - ${v}`);
    return 1;
  } catch (error) {
    console.error(`check:roles: could not run: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  } finally {
    await client.end().catch(() => undefined);
  }
}

process.exitCode = await main();
