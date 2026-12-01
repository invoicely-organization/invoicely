// INV-193 К1 and К2: the api answers a 4xx of the HTTP layer the contract has no own code for (405, 413, 429, any other
// 4xx) with REQUEST_REJECTED and keeps the status, and that real answer passes the check of the contract on a route that
// does not list the code, so `expectMatchesContract` and the web mock accept it (the review warnings on
// packages/shared/src/api/errors.ts:20 and :29 of PR #24).
//
// Decision (the task leaves the code to Yoan; the runner does not wait): REQUEST_REJECTED stays and the check accepts it
// with every 4xx (the second fix К2 offers); see packages/shared/src/api/request-rejected.test.ts for why.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/api/src/common/errors/index.ts exports `ApiExceptionFilter` (no constructor arguments), as in INV-106.
// - `@invoicely/shared` exports `responseIssues(route, status, body)` (an empty list: the answer fits) and `ApiRoute`.
// The test builds a small Nest app with a probe controller and sends requests through its HTTP handler in process.
import 'reflect-metadata';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import {
  Controller,
  Get,
  HttpException,
  type INestApplication,
  MethodNotAllowedException,
  Module,
  PayloadTooLargeException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { type ApiRoute, responseIssues } from '@invoicely/shared';
import { ApiExceptionFilter } from './index.js';

const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';

@Controller('companies/:companyId/probe-rejected')
class ProbeRejectedController {
  @Get('method-not-allowed')
  methodNotAllowed(): never {
    throw new MethodNotAllowedException(); // К2: "405"
  }

  @Get('payload-too-large')
  payloadTooLarge(): never {
    throw new PayloadTooLargeException(); // К2: "413"
  }

  @Get('too-many-requests')
  tooManyRequests(): never {
    throw new HttpException('ThrottlerException: Too Many Requests', 429); // К2: "429"
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException({ reason: 'probe' }, 418); // К2: "и всеки друг 4xx"
  }
}

@Module({ controllers: [ProbeRejectedController] })
class ProbeRejectedModule {}

// A made-up route of the registry that does not list REQUEST_REJECTED in `errors`.
const listInvoices: ApiRoute = {
  name: 'listInvoices',
  method: 'GET',
  path: '/companies/{companyId}/invoices',
  module: 'invoicing',
  access: 'read',
  idempotencyKey: false,
  params: z.object({ companyId: z.uuid() }),
  response: z.object({ items: z.array(z.object({ id: z.uuid(), number: z.string() })), nextCursor: z.string().nullable() }),
  errors: ['FORBIDDEN', 'NOT_FOUND'],
};

let app: INestApplication;
const base = `/api/v1/companies/${COMPANY_ID}/probe-rejected`;

beforeAll(async () => {
  app = await NestFactory.create(ProbeRejectedModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

// One request through the whole Nest app in process, without a port (the sandbox of the agents does not allow binding
// one): the request goes to the Express handler of the app, the answer is what the app ends the response with.
function get(path: string): Promise<{ status: number; body: unknown }> {
  const handler = app.getHttpAdapter().getInstance() as (req: IncomingMessage, res: ServerResponse) => void;
  return new Promise((done) => {
    const req = new IncomingMessage(new Socket());
    req.method = 'GET';
    req.url = `${base}/${path}`;
    req.headers = { host: 'localhost' };
    req.push(null);
    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const add = (chunk: unknown): void => {
      if (typeof chunk === 'string') chunks.push(Buffer.from(chunk));
      else if (chunk instanceof Uint8Array) chunks.push(Buffer.from(chunk));
    };
    res.write = ((chunk: unknown) => {
      add(chunk);
      return true;
    }) as ServerResponse['write'];
    res.end = ((chunk?: unknown) => {
      add(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      done({ status: res.statusCode, body: text === '' ? undefined : (JSON.parse(text) as unknown) });
      return res;
    }) as ServerResponse['end'];
    handler(req, res);
  });
}

const CASES = [
  ['method-not-allowed', 405], // К2: "405"
  ['payload-too-large', 413], // К2: "413"
  ['too-many-requests', 429], // К2: "429"
  ['teapot', 418], // К2: "и всеки друг 4xx"
] as const;

describe('К1: a 4xx without its own code answers with the one code REQUEST_REJECTED', () => {
  test.each(CASES)('К1: %s answers %i with REQUEST_REJECTED', async (path, status) => {
    const res = await get(path);

    expect(res.status).toBe(status); // INV-188 К1: the answer keeps its 4xx
    const code = (res.body as { error?: { code?: unknown } } | undefined)?.error?.code;
    expect(code).toBe('REQUEST_REJECTED'); // К1: decision above, one code for every 4xx without its own code
  });
});

describe('К2: the real answer of the api passes the check of the contract', () => {
  test.each(CASES)('К2: %s (%i) passes responseIssues for a route that does not list the code', async (path, status) => {
    const res = await get(path);

    expect(res.status).toBe(status); // INV-188 К1
    // К2: "Така expectMatchesContract и mock-ът на web ще чупят верен отговор": the check must accept it.
    expect(responseIssues(listInvoices, res.status, res.body)).toEqual([]);
  });
});
