// The OpenAPI document of the API, built from the route registry. Orval reads it and generates the client of apps/web.
import { z } from 'zod';
import { ANY_4XX_ERRORS, ERROR_STATUS, EVERY_ROUTE_ERRORS, apiErrorSchema, type ErrorCode } from '../src/api/errors.ts';
import { type ApiRoute, fullPath, successStatus } from '../src/api/route.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const ERROR_REF = { $ref: '#/components/schemas/ApiError' };

function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonObject {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any', target: 'draft-2020-12' });
  // The $schema of each schema is said once, by the OpenAPI version.
  return toJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== '$schema')));
}

function toJsonValue(value: unknown): Json {
  if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (typeof value === 'object') return toJson(value);
  throw new Error(`not a JSON value: ${typeof value}`);
}

function toJson(value: object): JsonObject {
  const out: JsonObject = {};
  for (const [key, entry] of Object.entries(value)) if (entry !== undefined) out[key] = toJsonValue(entry);
  return out;
}

// A file of a multipart body, as OpenAPI 3.1 says it (zod says `format: binary` with `contentEncoding`, which Orval
// reads as a text): Orval then takes a Blob for the field.
function multipartSchema(schema: JsonObject): JsonObject {
  const properties = schema['properties'];
  if (properties === null || typeof properties !== 'object' || Array.isArray(properties)) return schema;
  const fields = Object.entries(properties).map(([name, value]): [string, Json] => {
    const isFile = value !== null && typeof value === 'object' && !Array.isArray(value) && value['format'] === 'binary';
    return [name, isFile ? { type: 'string', contentMediaType: 'application/octet-stream' } : value];
  });
  return { ...schema, properties: Object.fromEntries(fields) };
}

function objectProperties(schema: JsonObject): { name: string; schema: Json; required: boolean }[] {
  const properties = schema['properties'];
  const required = Array.isArray(schema['required']) ? schema['required'] : [];
  if (properties === null || typeof properties !== 'object' || Array.isArray(properties)) return [];
  return Object.entries(properties).map(([name, value]) => ({ name, schema: value, required: required.includes(name) }));
}

function parameters(route: ApiRoute): Json[] {
  const out: Json[] = [];
  if (route.params) {
    for (const p of objectProperties(jsonSchema(route.params, 'input'))) {
      out.push({ name: p.name, in: 'path', required: true, schema: p.schema });
    }
  }
  if (route.query) {
    for (const p of objectProperties(jsonSchema(route.query, 'input'))) {
      out.push({ name: p.name, in: 'query', required: p.required, schema: p.schema });
    }
  }
  if (route.idempotencyKey) {
    // Required, so the generated function is not called without it.
    out.push({
      name: 'Idempotency-Key',
      in: 'header',
      required: true,
      description: 'Един ключ за едно намерение на потребителя (useIntent); повторът с него не се изпълнява втори път.',
      schema: { type: 'string', minLength: 1 },
    });
  }
  return out;
}

function responses(route: ApiRoute): JsonObject {
  const status = successStatus(route);
  // A 204 has no body, so it has no content.
  const out: JsonObject = {
    [String(status)]:
      status === 204
        ? { description: 'Успех, без тяло' }
        : { description: 'Успех', content: { 'application/json': { schema: jsonSchema(route.response, 'output') } } },
  };
  // The codes of the route and those of every route (login, database, unknown error), each once. A code
  // that answers with any 4xx goes under the OpenAPI 3.1 range key "4XX".
  const codes = [...new Set([...route.errors, ...EVERY_ROUTE_ERRORS])];
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes.filter((c) => !ANY_4XX_ERRORS.includes(c))) {
    byStatus.set(ERROR_STATUS[code], [...(byStatus.get(ERROR_STATUS[code]) ?? []), code]);
  }
  for (const [status, codes] of [...byStatus].sort(([a], [b]) => a - b)) {
    out[String(status)] = { description: codes.join(', '), content: { 'application/json': { schema: ERROR_REF } } };
  }
  const any4xx = codes.filter((c) => ANY_4XX_ERRORS.includes(c));
  if (any4xx.length > 0) {
    out['4XX'] = { description: any4xx.join(', '), content: { 'application/json': { schema: ERROR_REF } } };
  }
  return out;
}

export function buildOpenApi(routes: readonly ApiRoute[]): JsonObject {
  const paths: { [path: string]: JsonObject } = {};
  for (const route of routes) {
    const path = fullPath(route);
    const operation: JsonObject = {
      operationId: route.name,
      tags: [route.module],
      'x-access': route.access,
      parameters: parameters(route),
      responses: responses(route),
    };
    if (route.body) {
      operation['requestBody'] = {
        required: true,
        content:
          route.bodyType === 'multipart'
            ? { 'multipart/form-data': { schema: multipartSchema(jsonSchema(route.body, 'input')) } }
            : { 'application/json': { schema: jsonSchema(route.body, 'input') } },
      };
    }
    paths[path] = { ...paths[path], [route.method.toLowerCase()]: operation };
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Invoicely API',
      version: '1',
      description: 'Генерирано от регистъра в packages/shared/src/api с pnpm contract:build. Не се редактира на ръка.',
    },
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
    components: { schemas: { ApiError: jsonSchema(apiErrorSchema, 'output') } },
  };
}
