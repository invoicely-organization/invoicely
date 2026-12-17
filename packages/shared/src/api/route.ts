import type { z } from 'zod';
import type { ErrorCode } from './errors.ts';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

// One route of the API: one record of the registry. OpenAPI, the Orval client, the MSW mocks and the
// checks of the api are all built from it.
export interface ApiRoute {
  // camelCase; the OpenAPI operationId, so Orval names the function `name` and the hook `use<Name>`.
  readonly name: string;
  readonly method: HttpMethod;
  // Without /api/v1, with {param}: "/companies/{companyId}/documents".
  readonly path: string;
  // The module that owns the route (ADR-0004).
  readonly module: string;
  readonly access: 'read' | 'write';
  // The route asks for the Idempotency-Key header, so a repeated request does not act twice.
  readonly idempotencyKey: boolean;
  readonly params?: z.ZodObject;
  readonly query?: z.ZodObject;
  readonly body?: z.ZodType;
  // How the body is sent: JSON unless given; `multipart` is multipart/form-data, for a route that takes a file.
  readonly bodyType?: 'multipart';
  readonly response: z.ZodType;
  // The status of a success: 201 for POST, 200 otherwise, unless given; 202 for a long operation.
  readonly status?: 200 | 201 | 202 | 204;
  // The error codes the route may answer with.
  readonly errors: readonly ErrorCode[];
}

export const API_PREFIX = '/api/v1';

// The full path of a route on the API: "/api/v1/companies/{companyId}/documents".
export function fullPath(route: Pick<ApiRoute, 'path'>): string {
  return `${API_PREFIX}${route.path}`;
}

export function successStatus(route: Pick<ApiRoute, 'method' | 'status'>): number {
  return route.status ?? (route.method === 'POST' ? 201 : 200);
}
