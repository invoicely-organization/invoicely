// INV-81 К8: the static check of the migrations stops a migration that does UPDATE or DELETE of a value in a reference
// table, and names it; a migration that only fills the empty valid_to or superseded_by_id passes.
// ADR-006 §4: "Статична проверка отказва миграция с UPDATE или DELETE върху справочна таблица извън двете позволени
// колони." No database is needed; this file runs in `pnpm test`, so the check of the real migrations runs in CI.
//
// Contract assumed (the task gives the behaviour, not these names; the test author decided them, see the PR):
// - `pnpm --filter @invoicely/db run check:reference-migrations [dir]` checks every `*.sql` file in `dir` (default:
//   packages/db/migrations). Exit code 0 when green; non-zero when red, and the output names each refused migration
//   (its file name, with or without `.sql`).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'packages/db/migrations');

// Fixed made-up ids of reference rows (UUID v7 shape, ADR-003 §1), as a seed migration would name them.
const HOLIDAY_2026_12_25 = '019b0000-0000-7000-8000-000000001225';
const VAT_RULE_V1 = '019b0000-0000-7000-8000-00000000a001';
const VAT_RULE_V2 = '019b0000-0000-7000-8000-00000000a002';

function check(dir) {
  const args = ['--filter', '@invoicely/db', 'run', 'check:reference-migrations'];
  if (dir) args.push(dir);
  const r = spawnSync('pnpm', args, { cwd: root, encoding: 'utf8', timeout: 120_000 });
  return { status: r.status, out: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

const tmpDirs = [];
// A copy of the real migrations plus one probe migration `name`.sql with `sql`.
function withProbe(name, sql) {
  const dir = mkdtempSync(join(tmpdir(), 'inv81-migrations-'));
  tmpDirs.push(dir);
  cpSync(migrationsDir, dir, { recursive: true });
  writeFileSync(join(dir, `${name}.sql`), sql);
  return dir;
}

describe('К8: the static check of migrations on reference tables', () => {
  after(() => {
    for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
  });

  test('К8: the real migrations pass the check', () => {
    const r = check();
    assert.equal(r.status, 0, `the check is red on packages/db/migrations:\n${r.out.slice(-3000)}`); // К8, ADR-006 §4
  });

  test('К8: a migration with UPDATE app.holidays SET title is stopped and named', () => {
    const name = '9001_probe_holiday_title';
    // К8: "например UPDATE app.holidays SET title = …"
    const dir = withProbe(name, `UPDATE app.holidays SET title = 'Рождество Христово' WHERE id = '${HOLIDAY_2026_12_25}';\n`);
    const r = check(dir);
    assert.notEqual(r.status, 0, `the check let through a migration that changes holidays.title:\n${r.out.slice(-3000)}`); // К8: "проверката я спира"
    assert.ok(r.out.includes(name), `the check does not name the migration ${name}:\n${r.out.slice(-3000)}`); // К8: "и назовава миграцията"
  });

  test('К8: a migration with DELETE FROM app.deadline_rules is stopped and named', () => {
    const name = '9002_probe_delete_rule';
    const dir = withProbe(name, `DELETE FROM app.deadline_rules WHERE id = '${VAT_RULE_V1}';\n`);
    const r = check(dir);
    assert.notEqual(r.status, 0, `the check let through a DELETE on deadline_rules:\n${r.out.slice(-3000)}`); // К8; ADR-006 §4 "Миграция никога не прави ... DELETE"
    assert.ok(r.out.includes(name), `the check does not name the migration ${name}:\n${r.out.slice(-3000)}`); // К8
  });

  test('К8: a migration that sets valid_to together with title is stopped and named', () => {
    const name = '9003_probe_valid_to_and_title';
    const dir = withProbe(
      name,
      `UPDATE app.holidays SET valid_to = '2026-12-31', title = 'Коледа' WHERE id = '${HOLIDAY_2026_12_25}';\n`,
    );
    const r = check(dir);
    assert.notEqual(r.status, 0, `the check let through a change of title next to valid_to:\n${r.out.slice(-3000)}`); // К8; ADR-006 §4 "извън двете позволени колони"
    assert.ok(r.out.includes(name), `the check does not name the migration ${name}:\n${r.out.slice(-3000)}`); // К8
  });

  test('К8: a migration that only fills the empty valid_to and superseded_by_id passes', () => {
    const name = '9004_probe_fill_valid_to_and_superseded_by';
    // ADR-006 §2 "Законът се променя от дата" and "Грешка във версия": the two allowed changes.
    const dir = withProbe(
      name,
      [
        `UPDATE app.deadline_rules SET valid_to = '2026-12-31' WHERE id = '${VAT_RULE_V1}' AND valid_to IS NULL;`,
        `UPDATE app.deadline_rules SET superseded_by_id = '${VAT_RULE_V2}' WHERE id = '${VAT_RULE_V1}' AND superseded_by_id IS NULL;`,
        '',
      ].join('\n'),
    );
    const r = check(dir);
    assert.equal(r.status, 0, `the check stopped a migration that only fills valid_to and superseded_by_id:\n${r.out.slice(-3000)}`); // К8: "минава"
  });
});
