import { type ApiRoute, describeIssues, fullPath, responseIssues } from '@invoicely/shared';
import { getResponse, type HttpHandler } from 'msw';
import { apiBaseUrl } from '../../../config';
import { STORAGE_ORIGIN } from './document-upload.mocks';

// Sample values for the path parameters: the first one that passes the schema of the parameter.
const SAMPLE_VALUES = ['0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d', '2026-10', '2026-10-31', '204567893', 'sample'];

// "*/api/v1/companies/:companyId/samples" -> "/companies/{companyId}/samples"; null outside /api/v1.
function registryPath(path: string): string | null {
  const at = path.indexOf('/api/v1/');
  if (at === -1) return null;
  return path.slice(at + '/api/v1'.length).replace(/:(\w+)/g, '{$1}');
}

function sampleUrl(route: ApiRoute): string {
  const filled = fullPath(route).replace(/\{(\w+)\}/g, (_m, name: string) => {
    const params = route.params?.partial();
    const value = SAMPLE_VALUES.find((v) => params === undefined || params.safeParse({ [name]: v }).success);
    return encodeURIComponent(value ?? 'sample');
  });
  return new URL(filled, apiBaseUrl).href;
}

async function readBody(res: Response): Promise<{ ok: true; body: unknown } | { ok: false }> {
  const text = await res.text();
  if (text === '') return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

async function problemsOf(handler: HttpHandler, routes: readonly ApiRoute[]): Promise<string | null> {
  const { method, path } = handler.info;
  const name = `${String(method)} ${String(path)}`;
  const at = typeof path === 'string' ? registryPath(path) : null;
  // The signed address of Storage the browser PUTs a file to (INV-133) is not a route of the registry; every other
  // address, under /api/v1 or not, is checked.
  if (at === null && typeof path === 'string' && path.startsWith(STORAGE_ORIGIN)) return null;
  const route = routes.find((r) => r.method === String(method).toUpperCase() && r.path === at);
  if (route === undefined) return `Mock ${name}: няма такъв маршрут в регистъра`;

  const hasBody = route.method !== 'GET' && route.method !== 'DELETE';
  const request = new Request(sampleUrl(route), {
    method: route.method,
    ...(hasBody ? { body: '{}', headers: { 'content-type': 'application/json' } } : {}),
  });
  const res = await getResponse([handler], request);
  if (res === undefined) return `${route.name} (${name}): mock-ът не отговаря на ${request.url}`;
  const read = await readBody(res);
  if (!read.ok) return `${route.name} (${name}): отговорът не е JSON`;
  const issues = responseIssues(route, res.status, read.body);
  return issues.length === 0 ? null : describeIssues(route, issues);
}

// К4: calls every handler for its route and checks its answer by the route's response schema; rejects with the route
// and the field of every answer that breaks it, and with every handler that has no route in the registry.
export async function checkMocks(handlers: readonly HttpHandler[], routes: readonly ApiRoute[]): Promise<void> {
  const problems = (await Promise.all(handlers.map((h) => problemsOf(h, routes)))).filter((p) => p !== null);
  if (problems.length > 0) throw new Error(problems.join('\n'));
}
