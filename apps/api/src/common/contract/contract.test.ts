// INV-106 К7 and К8: the api side of the contract. К7: expectMatchesContract(route, response), the helper for api tests
// (ADR-002 §8 "Проверка на отговора"). К8: a route of the api under /api/v1 that is not in the registry fails the
// contract test with its path. INV-222 К6: there is no list of exceptions; GET /api/v1/me is in the registry as every
// other route.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - packages/shared (`@invoicely/shared`) exports the registry `routes` and the type `ApiRoute` (one route: name, method,
//   path without /api/v1 with {param}, module, access, idempotencyKey, params?, query?, body?, response, errors).
// - apps/api/src/common/contract/index.ts exports
//   - `expectMatchesContract(route: ApiRoute, response: { status: number; body: unknown }): void`: throws (synchronously)
//     an Error whose message names the field, when the body has a field that the response schema does not have, or
//     lacks a required one; nested fields are named by their dotted path (`lines.0.vatRateBp`, as in ADR-001 §11);
//   - `unregisteredRoutes(app: INestApplication, routes: readonly ApiRoute[]): string[] | Promise<string[]>`: the routes
//     of an initialised app under /api/v1 that are not in `routes` (same method and path); each entry is
//     "METHOD /api/v1/path" (`{param}` or `:param`). Routes outside /api/v1 (GET /health) are not its business.
// - AppModule.forRoot(config) builds the app without a database connection (the pool connects lazily).
import 'reflect-metadata';
import { Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { routes, type ApiRoute } from '@invoicely/shared';
import { AppModule } from '../../app.module.js';
import { expectMatchesContract, unregisteredRoutes } from './index.js';

// A probe route of the test only: an issued invoice (ADR-002 §8: cents, basis points, 10-digit numbers).
const getIssuedInvoice = {
  name: 'getIssuedInvoice',
  method: 'GET',
  path: '/companies/{companyId}/issued-invoices/{invoiceId}',
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: z.object({ companyId: z.uuid(), invoiceId: z.uuid() }),
  response: z.object({
    id: z.uuid(),
    number: z.string().regex(/^\d{10}$/),
    counterpartyName: z.string(),
    grossCents: z.int(),
    lines: z.array(z.object({ description: z.string(), netCents: z.int(), vatRateBp: z.int() })),
  }),
  errors: ['FORBIDDEN', 'NOT_FOUND'],
} satisfies ApiRoute;

const invoice = {
  id: '0193b7d2-4c1e-7a2b-9d3f-5e6a7b8c9d0e',
  number: '0000000151',
  counterpartyName: 'Ястребов ЕООД',
  grossCents: 120000,
  lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 100000, vatRateBp: 2000 }],
};

function messageOf(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

describe('К7: expectMatchesContract(route, response)', () => {
  test('К7: a response by the schema passes', () => {
    expect(() => expectMatchesContract(getIssuedInvoice, { status: 200, body: invoice })).not.toThrow();
  });

  test('К7: a field that is not in the schema fails and names the field', () => {
    const message = messageOf(() =>
      expectMatchesContract(getIssuedInvoice, { status: 200, body: { ...invoice, internalNote: 'само за счетоводителя' } }),
    );
    expect(message).toContain('internalNote'); // К7: "поле, което го няма в схемата ... назовава полето"
  });

  test('К7: a missing required field fails and names the field', () => {
    const withoutGross = { id: invoice.id, number: invoice.number, counterpartyName: invoice.counterpartyName, lines: invoice.lines };
    const message = messageOf(() => expectMatchesContract(getIssuedInvoice, { status: 200, body: withoutGross }));
    expect(message).toContain('grossCents'); // К7: "липсващо задължително поле ... назовава полето"
  });

  test('К7: a missing nested field is named by its path', () => {
    const body = { ...invoice, lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 100000 }] };
    const message = messageOf(() => expectMatchesContract(getIssuedInvoice, { status: 200, body }));
    expect(message).toContain('lines.0.vatRateBp'); // К7; ADR-001 §11: the dotted path of the field
  });
});

// К8: a probe app with one registered route and three routes the registry given to the check does not have.
@Controller('companies/:companyId/issued-invoices')
class ProbeInvoicesController {
  @Get(':invoiceId')
  get(): unknown {
    return {};
  }

  // Same path, another method: not in the registry.
  @Post(':invoiceId')
  change(): unknown {
    return {};
  }
}

@Controller('companies/:companyId/mystery-reports')
class ProbeMysteryController {
  @Get()
  list(): unknown {
    return { items: [] };
  }
}

@Controller()
class ProbeMeController {
  // GET /api/v1/me: a route of the first stage. The registry of this probe does not have it, so it is reported as any
  // other one (INV-222 К6: "списък с изключения няма").
  @Get('me')
  me(): unknown {
    return {};
  }
}

@Controller('health')
class ProbeHealthController {
  @Get()
  check(): unknown {
    return { status: 'ok' };
  }
}

@Module({ controllers: [ProbeInvoicesController, ProbeMysteryController, ProbeMeController, ProbeHealthController] })
class ProbeModule {}

describe('К8: a route of the api that is not in the registry', () => {
  let app: INestApplication;
  let found: string[];

  beforeAll(async () => {
    app = await NestFactory.create(ProbeModule, { logger: false });
    app.setGlobalPrefix('api/v1', { exclude: ['health'] });
    await app.init();
    found = await unregisteredRoutes(app, [getIssuedInvoice]);
  });

  afterAll(async () => {
    await app?.close();
  });

  test('К8: a route under /api/v1 outside the registry is reported with its path', () => {
    expect(found.some((r) => /^GET \/api\/v1\/companies\/(\{companyId\}|:companyId)\/mystery-reports\/?$/.test(r))).toBe(true); // К8
  });

  test('К8: the same path with a method the registry does not have is reported', () => {
    expect(
      found.some((r) => /^POST \/api\/v1\/companies\/(\{companyId\}|:companyId)\/issued-invoices\/(\{invoiceId\}|:invoiceId)$/.test(r)),
    ).toBe(true); // К8
  });

  test('INV-222 К6: a route of the first stage that the registry does not have is reported with its path; no list excuses it', () => {
    expect(found).toContain('GET /api/v1/me'); // К6: "казва кой е адресът"
  });

  test('К8: a route in the registry and a route outside /api/v1 are not reported', () => {
    expect(found).toHaveLength(3);
    expect(found.join('\n')).not.toMatch(/health/);
    expect(found.join('\n')).not.toMatch(/^GET .*issued-invoices/m);
  });
});

describe('К8: the routes of the real api', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const databaseUrl = 'postgresql://app_api:not-a-password@127.0.0.1:1/postgres';
    app = await NestFactory.create(AppModule.forRoot({ migrationsDatabaseUrl: databaseUrl, databaseUrl }), { logger: false });
    // As apps/api/src/main.ts: every route under /api/v1, the health checks outside it.
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  test('К8, INV-222 К6: every route of the api under /api/v1 is in the registry', async () => {
    expect(await unregisteredRoutes(app, routes)).toEqual([]); // К8: the diff names the path of each one
  });
});

// INV-222 К6: the 14 routes of the first stage are records of the registry, so nothing but the registry excuses them.
describe('INV-222 К6: the routes of the first stage are in the registry', () => {
  const FIRST_STAGE: readonly string[] = [
    'GET /me',
    'GET /workspaces/{workspaceId}',
    'PATCH /workspaces/{workspaceId}',
    'GET /workspaces/{workspaceId}/members',
    'DELETE /workspaces/{workspaceId}/members/{userId}',
    'GET /workspaces/{workspaceId}/invitations',
    'POST /workspaces/{workspaceId}/invitations',
    'DELETE /workspaces/{workspaceId}/invitations/{id}',
    'POST /invitations/{token}/accept',
    'POST /workspaces/{workspaceId}/companies',
    'GET /companies/{companyId}',
    'PATCH /companies/{companyId}',
    'GET /companies/{companyId}/findings',
    'POST /companies/{companyId}/findings/{findingId}/dismiss',
  ];

  test.each(FIRST_STAGE)('К6: %s is a record of the registry', (route) => {
    expect(routes.map((r) => `${r.method} ${r.path}`)).toContain(route);
  });

  test('К6: the module of the contract of the api exports no list of exceptions', async () => {
    expect(Object.keys(await import('./index.js')).sort()).toEqual(['expectMatchesContract', 'unregisteredRoutes']);
  });
});
