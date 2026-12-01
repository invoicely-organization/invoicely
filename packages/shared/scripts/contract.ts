// `pnpm contract:build` and `pnpm contract:check` (INV-106 "Какво правим" т. 2, 3, 7).
//   build: writes packages/shared/openapi.json from the route registry, then the Orval client of apps/web
//          (apps/web/src/shared/api/generated: types and TanStack Query hooks).
//   check: builds both into temporary places and fails with "Договорът е променен: пусни pnpm contract:build" when the
//          committed files differ (К3; it runs in `pnpm test`).
// Three environment variables replace the inputs and outputs (the e2e test builds a probe registry with them):
// CONTRACT_REGISTRY (a .ts module that exports `routes`), CONTRACT_OPENAPI and CONTRACT_CLIENT_DIR.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HTTP_METHODS, type ApiRoute } from '../src/api/route.ts';
import { buildOpenApi } from './openapi.ts';

export const STALE_MESSAGE = 'Договорът е променен: пусни pnpm contract:build';

const sharedDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = resolve(sharedDir, '../../apps/web');

const registryPath = process.env['CONTRACT_REGISTRY'] ?? join(sharedDir, 'src/api/routes.ts');
const openapiPath = process.env['CONTRACT_OPENAPI'] ?? join(sharedDir, 'openapi.json');
const clientDir = process.env['CONTRACT_CLIENT_DIR'] ?? join(webDir, 'src/shared/api/generated');

function isRoute(value: unknown): value is ApiRoute {
  if (value === null || typeof value !== 'object') return false;
  const r: { [key: string]: unknown } = { ...value };
  return (
    typeof r['name'] === 'string' &&
    typeof r['path'] === 'string' &&
    typeof r['module'] === 'string' &&
    typeof r['idempotencyKey'] === 'boolean' &&
    HTTP_METHODS.some((m) => m === r['method']) &&
    (r['access'] === 'read' || r['access'] === 'write') &&
    Array.isArray(r['errors']) &&
    typeof r['response'] === 'object'
  );
}

async function loadRoutes(): Promise<readonly ApiRoute[]> {
  const mod: { routes?: unknown } = await import(pathToFileURL(registryPath).href);
  const list = mod.routes;
  if (!Array.isArray(list)) throw new Error(`${registryPath} does not export an array "routes"`);
  const bad = list.findIndex((r) => !isRoute(r));
  if (bad !== -1) throw new Error(`${registryPath}: routes[${bad}] is not a route of the registry`);
  const names = new Set<string>();
  const out: ApiRoute[] = [];
  for (const route of list) {
    if (!isRoute(route)) continue;
    if (names.has(route.name)) throw new Error(`${registryPath}: two routes are named "${route.name}"`);
    names.add(route.name);
    out.push(route);
  }
  return out;
}

function openApiText(routes: readonly ApiRoute[]): string {
  return `${JSON.stringify(buildOpenApi(routes), null, 2)}\n`;
}

// Orval with the config of apps/web, reading `input` and writing the client into `output`.
function runOrval(input: string, output: string): void {
  const bin = join(webDir, 'node_modules/.bin/orval');
  const r = spawnSync(bin, ['--config', join(webDir, 'orval.config.ts')], {
    cwd: webDir,
    encoding: 'utf8',
    env: { ...process.env, ORVAL_INPUT: input, ORVAL_OUTPUT: output },
  });
  if (r.status !== 0) {
    throw new Error(`orval failed:\n${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}`);
  }
  for (const [name, text] of filesUnder(output)) {
    const keyed = withContractKeys(text);
    if (keyed !== text) writeFileSync(join(output, name), keyed);
  }
}

// ADR-001 §4: the query key starts with the company, ["company", companyId, "documents", ...], with the workspace,
// ["workspace", workspaceId, "dashboard"], or is the path without /api/v1 (["me"]). Orval splits the key by the
// segments of the path ("api", "v1", "companies", companyId, ...); this drops /api/v1 and names the owner in the
// singular, so a write invalidates everything of the company by the prefix ["company", companyId].
const KEY_PREFIX = new RegExp(String.raw`(\[\s*)['"]api['"]\s*,\s*['"]v1['"]\s*,\s*`, 'g');
const OWNER = new RegExp(String.raw`(\[\s*)['"](companies|workspaces)['"]\s*,\s*(companyId|workspaceId)\b`, 'g');

function withContractKeys(code: string): string {
  return code
    .replace(KEY_PREFIX, '$1')
    .replace(OWNER, (_match, open: string, owner: string, id: string) =>
      `${open}'${owner === 'companies' ? 'company' : 'workspace'}', ${id}`,
    );
}

function filesUnder(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.set(relative(dir, p), readFileSync(p, 'utf8'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

function differences(expected: Map<string, string>, actual: Map<string, string>): string[] {
  const names = new Set([...expected.keys(), ...actual.keys()]);
  return [...names].filter((n) => expected.get(n) !== actual.get(n)).sort();
}

async function build(): Promise<void> {
  const routes = await loadRoutes();
  writeFileSync(openapiPath, openApiText(routes));
  rmSync(clientDir, { recursive: true, force: true });
  runOrval(openapiPath, clientDir);
  console.log(`contract:build: ${routes.length} routes -> ${openapiPath}, ${clientDir}`);
}

async function check(): Promise<boolean> {
  const routes = await loadRoutes();
  const stale: string[] = [];
  const text = openApiText(routes);
  if (!existsSync(openapiPath) || readFileSync(openapiPath, 'utf8') !== text) stale.push(openapiPath);

  const tmp = mkdtempSync(join(tmpdir(), 'invoicely-contract-'));
  // The probe client sits next to the real one, so its imports of shared/api are the same relative paths.
  const probeDir = join(dirname(clientDir), `.contract-check-${randomBytes(4).toString('hex')}`);
  try {
    const input = join(tmp, 'openapi.json');
    writeFileSync(input, text);
    runOrval(input, probeDir);
    for (const name of differences(filesUnder(probeDir), filesUnder(clientDir))) stale.push(join(clientDir, name));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    rmSync(probeDir, { recursive: true, force: true });
  }

  if (stale.length === 0) {
    console.log('contract:check: openapi.json and the generated client are current');
    return true;
  }
  console.error(`${STALE_MESSAGE}\n${stale.map((f) => `  ${f}`).join('\n')}`);
  return false;
}

const command = process.argv[2];
try {
  if (command === 'build') await build();
  else if (command === 'check') process.exitCode = (await check()) ? 0 : 1;
  else throw new Error('usage: contract.ts build | check');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
