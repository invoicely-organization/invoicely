// The static check of the migrations on reference tables (ADR-006 §4: "Статична проверка отказва миграция с UPDATE или
// DELETE върху справочна таблица извън двете позволени колони"):
//   pnpm --filter @invoicely/db run check:reference-migrations [dir]
// checks every *.sql file in dir (default: packages/db/migrations). A migration is refused, by name, when it deletes or
// truncates rows of a reference table, turns its triggers off, or updates a column other than valid_to and
// superseded_by_id. Exit code 0 when green; 1 with one line per refused statement when red; 2 when it could not run.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REFERENCE_MUTABLE_COLUMNS, REFERENCE_TABLES } from '../src/reference-tables.ts';

const DEFAULT_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

// app.vat_treatments, "app"."vat_treatments", vat_treatments (the schema is optional, the names may be quoted).
const TABLE = `(?:"?app"?\\s*\\.\\s*)?"?(${REFERENCE_TABLES.join('|')})"?(?![\\w"])`;
const UPDATE_RE = new RegExp(`\\bupdate\\s+(?:only\\s+)?${TABLE}(?:\\s+(?:as\\s+)?(?!set\\b)\\w+)?\\s+set\\b([\\s\\S]*)`, 'i');
const REFUSED: ReadonlyArray<{ re: RegExp; what: string }> = [
  { re: new RegExp(`\\bdelete\\s+from\\s+(?:only\\s+)?${TABLE}`, 'i'), what: 'DELETE' },
  { re: new RegExp(`\\btruncate\\s+(?:table\\s+)?(?:only\\s+)?${TABLE}`, 'i'), what: 'TRUNCATE' },
  { re: new RegExp(`\\balter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${TABLE}\\s+disable\\s+trigger\\b`, 'i'), what: 'DISABLE TRIGGER' },
];
const ALLOWED = new Set<string>(REFERENCE_MUTABLE_COLUMNS);

function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

// Splits at the commas that are not inside parentheses or quotes.
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = '';
  for (const ch of text) {
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

// The columns an UPDATE sets: `a = 1, b = 2` or `(a, b) = (1, 2)`; the SET list ends at WHERE, FROM or RETURNING.
function setColumns(afterSet: string): string[] {
  const list = afterSet.split(/\b(?:where|from|returning)\b/i)[0] ?? '';
  const columns: string[] = [];
  for (const assignment of splitTopLevel(list)) {
    const target = (assignment.split('=')[0] ?? '').trim();
    const names = target.startsWith('(') ? target.slice(1, -1).split(',') : [target];
    for (const n of names) columns.push(n.trim().replace(/^"|"$/g, '').toLowerCase());
  }
  return columns.filter((c) => c !== '');
}

function refusedStatements(sql: string): string[] {
  const found: string[] = [];
  for (const statement of stripComments(sql).split(';')) {
    for (const { re, what } of REFUSED) {
      const m = re.exec(statement);
      if (m !== null) found.push(`${what} on app.${m[1] ?? '?'}: a reference row is never deleted (ADR-006 §2, §4)`);
    }
    const u = UPDATE_RE.exec(statement);
    if (u !== null) {
      const other = setColumns(u[2] ?? '').filter((c) => !ALLOWED.has(c));
      if (other.length > 0) {
        found.push(`UPDATE of ${other.join(', ')} on app.${u[1] ?? '?'}: only ${[...ALLOWED].join(' and ')} may be set (ADR-006 §2, §4)`);
      }
    }
  }
  return found;
}

function main(): number {
  const dir = resolve(process.argv[2] ?? DEFAULT_DIR);
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  } catch (error) {
    console.error(`check:reference-migrations: could not read ${dir}: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const violations: string[] = [];
  for (const file of files) {
    for (const v of refusedStatements(readFileSync(join(dir, file), 'utf8'))) violations.push(`${file}: ${v}`);
  }
  if (violations.length === 0) {
    console.log(`check:reference-migrations: green, ${files.length} migration(s) change no reference value`);
    return 0;
  }
  console.error(`check:reference-migrations: red, ${violations.length} refused statement(s):`);
  for (const v of violations) console.error(`  - ${v}`);
  return 1;
}

process.exitCode = main();
