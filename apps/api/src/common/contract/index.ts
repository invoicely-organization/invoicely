// common/contract: the api side of the contract (INV-106). The routes of the api match the registry of
// packages/shared (К8, `unregisteredRoutes`), and api tests check an answer by the response schema of its route
// (К7, `expectMatchesContract`; ADR-002 §8 "Проверка на отговора").
import type { INestApplication } from '@nestjs/common';
import { type ApiRoute, API_PREFIX, describeIssues, fullPath, responseIssues } from '@invoicely/shared';

// The routes of M1 under /api/v1 that are not in the registry yet (Извън обхвата: they move to the registry in a
// task after M2). A new route never goes here: it goes into packages/shared/src/api.
// INV-80 adds the two routes of the workspace of ADR-002 §9 (M1, Кантора).
export const M1_ROUTES: readonly string[] = [
  'GET /api/v1/me',
  'GET /api/v1/workspaces/{workspaceId}',
  'PATCH /api/v1/workspaces/{workspaceId}',
  // INV-85: the team of the workspace (ADR-002 §9, Кантора).
  'GET /api/v1/workspaces/{workspaceId}/members',
  'DELETE /api/v1/workspaces/{workspaceId}/members/{userId}',
  'GET /api/v1/workspaces/{workspaceId}/invitations',
  'POST /api/v1/workspaces/{workspaceId}/invitations',
  'DELETE /api/v1/workspaces/{workspaceId}/invitations/{id}',
  'POST /api/v1/invitations/{token}/accept',
  // INV-82 adds the routes of companies and the list of the dashboard of ADR-002 §9 (M1, Фирми); the registry by ЕИК
  // moved to the registry of packages/shared with INV-132.
  'POST /api/v1/workspaces/{workspaceId}/companies',
  'GET /api/v1/companies/{companyId}',
  'PATCH /api/v1/companies/{companyId}',
  'GET /api/v1/workspaces/{workspaceId}/dashboard',
  // INV-84: the findings of a company (ADR-002 §9, Находки; M1).
  'GET /api/v1/companies/{companyId}/findings',
  'POST /api/v1/companies/{companyId}/findings/{findingId}/dismiss',
];

// К7: throws an Error that names the route and every field, when the body has a field the response schema does not
// have, lacks a required one or has a wrong one; an error answer is checked by the error format of the contract.
export function expectMatchesContract(route: ApiRoute, response: { status: number; body: unknown }): void {
  const issues = responseIssues(route, response.status, response.body);
  if (issues.length > 0) throw new Error(describeIssues(route, issues));
}

// An object or a function with properties (the Express app is a function).
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

// The routes Express has for the app, as "METHOD /path" with {param}.
function expressRoutes(app: INestApplication): string[] {
  const instance: unknown = app.getHttpAdapter().getInstance();
  if (!isRecord(instance)) return [];
  const router = instance['router'] ?? instance['_router'];
  const stack = isRecord(router) && Array.isArray(router['stack']) ? router['stack'] : [];
  const out: string[] = [];
  for (const layer of stack) {
    const route = isRecord(layer) ? layer['route'] : undefined;
    if (!isRecord(route) || typeof route['path'] !== 'string' || !isRecord(route['methods'])) continue;
    const path = route['path'].replace(/:(\w+)/g, '{$1}');
    for (const [method, on] of Object.entries(route['methods'])) {
      if (on === true && method !== '_all') out.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return out;
}

// К8: the routes of an initialised app under /api/v1 that are neither in `routes` (same method and path) nor in
// M1_ROUTES; each as "METHOD /api/v1/path" with {param}.
export function unregisteredRoutes(app: INestApplication, routes: readonly ApiRoute[]): string[] {
  const known = new Set([...M1_ROUTES, ...routes.map((r) => `${r.method} ${fullPath(r)}`)]);
  const prefix = `${API_PREFIX}/`;
  return [...new Set(expressRoutes(app))]
    .map((r) => r.replace(/\/$/, ''))
    .filter((r) => r.split(' ')[1]?.startsWith(prefix) === true && !known.has(r))
    .sort();
}
