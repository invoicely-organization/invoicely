import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { LoggerService } from '@nestjs/common';
import { Client } from 'pg';
import { z } from 'zod';

// The migrations run when the api starts, before it takes requests, with the role app_owner.
// They are the committed SQL of drizzle-kit in packages/db/migrations, in
// the order of its journal; each runs in its own transaction and is written into drizzle.__drizzle_migrations, the
// table drizzle-kit itself keeps, so a migration never runs twice. A failed migration stops the start.

const BREAKPOINT = '--> statement-breakpoint';
// One api at a time migrates: during a deploy the old and the new version run together.
const LOCK_KEY = 7_600_076;

const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string().min(1), when: z.number().int() })),
});

export interface Migration {
  readonly tag: string;
  readonly when: number;
  readonly hash: string;
  readonly statements: readonly string[];
}

export function migrationsFolder(): string {
  return join(dirname(require.resolve('@invoicely/db/package.json')), 'migrations');
}

function readMigrations(folder: string): Migration[] {
  const journal = journalSchema.parse(JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')));
  return journal.entries.map(({ tag, when }) => {
    const text = readFileSync(join(folder, `${tag}.sql`), 'utf8');
    return {
      tag,
      when,
      hash: createHash('sha256').update(text).digest('hex'),
      statements: text
        .split(BREAKPOINT)
        .map((s) => s.trim())
        .filter((s) => s !== ''),
    };
  });
}

// A row of drizzle.__drizzle_migrations: a migration done.
export interface DoneMigration {
  readonly hash: string;
  readonly createdAt: number;
}

// The migrations after the last one done. A database whose history has a migration that is not in the journal is of
// the old chain: it is not migrated (its 0000_initial would fail on the tables it already has) but recreated.
export function pendingMigrations(done: readonly DoneMigration[], migrations: readonly Migration[]): Migration[] {
  const known = new Set(migrations.map((m) => m.hash));
  if (done.some((d) => !known.has(d.hash))) {
    throw new Error(
      'The database holds the old chain of migrations, which the journal no longer has. It is not migrated: recreate it ' +
        'as the README says (DROP SCHEMA IF EXISTS app, pgboss, drizzle CASCADE; as postgres), then start the api again.',
    );
  }
  const lastWhen = Math.max(-1, ...done.map((d) => d.createdAt));
  return migrations.filter((m) => m.when > lastWhen);
}

// What went wrong, from Postgres or the driver; never the address of the database (it holds the password).
function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = 'code' in error && typeof error.code === 'string' ? ` (${error.code})` : '';
  return `${error.message}${code}`;
}

// Returns true when the database is at the last migration; false (after logging why) when the api must not start.
export async function runMigrations(connectionString: string, logger: LoggerService): Promise<boolean> {
  const client = new Client({ connectionString, application_name: 'invoicely-migrations' });
  let current: string | null = null;
  try {
    const migrations = readMigrations(migrationsFolder());
    await client.connect();
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query('create schema if not exists drizzle');
    await client.query(
      'create table if not exists drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)',
    );
    const done = await client.query<{ hash: string; createdAt: string | null }>(
      'select hash, created_at::text as "createdAt" from drizzle.__drizzle_migrations',
    );
    const pending = pendingMigrations(
      done.rows.map((r) => ({ hash: r.hash, createdAt: Number(r.createdAt ?? -1) })),
      migrations,
    );
    if (pending.length === 0) {
      logger.log(`No new migrations: the database is at ${migrations.at(-1)?.tag ?? 'no migration'}`);
      return true;
    }
    for (const migration of pending) {
      current = migration.tag;
      logger.log(`Migration ${migration.tag}: running`);
      await client.query('begin');
      for (const statement of migration.statements) await client.query(statement);
      await client.query('insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)', [
        migration.hash,
        migration.when,
      ]);
      await client.query('commit');
      logger.log(`Migration ${migration.tag}: done`);
    }
    logger.log(`${pending.length} new migration(s) done`);
    return true;
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    logger.error(
      current === null ? `The migrations could not run: ${reason(error)}` : `Migration ${current} failed: ${reason(error)}`,
    );
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}
