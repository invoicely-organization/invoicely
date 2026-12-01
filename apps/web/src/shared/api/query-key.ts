// The query key of every generated hook (ADR-001 §4), set in apps/web/orval.config.ts as `override.query.queryKey`:
// Orval calls it with the arguments of the route and its address, so the key does not depend on the names of the path
// parameters or on the form of Orval's own key.
//   /api/v1/companies/{companyId}/documents?period=2026-10 -> ["company", companyId, "documents", { period }]
//   /api/v1/workspaces/{workspaceId}/dashboard             -> ["workspace", workspaceId, "dashboard"]
//   /api/v1/me                                             -> ["me"]
// A write invalidates everything of the company by the prefix ["company", companyId].

// The prefix of every path of the contract (packages/shared/openapi.json); it is not part of the key.
const API_PREFIX = ['api', 'v1'];

// The owner of the data in the key is in the singular.
const OWNERS: Readonly<Record<string, string>> = { companies: 'company', workspaces: 'workspace' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function segmentsOf(url: string): string[] {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  const segments = path.split('/').filter((s) => s !== '');
  const rest = API_PREFIX.every((p, i) => segments[i] === p) ? segments.slice(API_PREFIX.length) : segments;
  const [owner, ...tail] = rest;
  if (owner === undefined) return rest;
  return [OWNERS[owner] ?? owner, ...tail];
}

// `args` are the arguments of the generated function ({ companyId, params, ... }); only the query (`params`) goes into
// the key, the path parameters are already in `url`. A hook passes its `queryOptions` next to `url`; they are not part
// of the key. Not named `queryKey`: a generated hook calls it to set its own local `const queryKey`, and a function of
// the same name would be shadowed there (TS2448, a ReferenceError at run time).
export function buildQueryKey(args: unknown, { url }: { readonly url: string; readonly queryOptions?: unknown }): unknown[] {
  const params = isRecord(args) ? args['params'] : undefined;
  const query = isRecord(params) && Object.values(params).some((v) => v !== undefined) ? [params] : [];
  return [...segmentsOf(url), ...query];
}
