// INV-188 К1: every HttpException with a status under 500 answers in the error format of the contract, with a code and a
// message; an unknown 4xx never becomes 500 INTERNAL_ERROR and is not logged as an error (ADR-002 §8: every error is in
// the format of the contract, with a code; the review warning on api-exception.filter.ts:18 of PR #21).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/api/src/common/errors/index.ts exports `ApiExceptionFilter` (no constructor arguments), as in INV-106.
// - `@invoicely/shared` exports `ERROR_CODES` and `apiErrorSchema`. INV-188 К5 adds 'UNAUTHENTICATED' (401) to them.
// - A 4xx the contract has no own code for gets some code of ERROR_CODES (the implementer picks it; ADR-002 §8: "кодовете
//   са изброими стойности в shared") and a message in Bulgarian (Речник: "текстовете на екрана са на български").
// The test builds a small Nest app with a probe controller and sends requests through its HTTP handler in process.
import 'reflect-metadata';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import {
  Controller,
  Get,
  HttpException,
  type INestApplication,
  type LoggerService,
  MethodNotAllowedException,
  Module,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { apiErrorSchema, ERROR_CODES } from '@invoicely/shared';
import { ApiExceptionFilter } from './index.js';

const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const CYRILLIC = /[А-Яа-я]/;

@Controller('companies/:companyId/probe-http')
class ProbeHttpController {
  // Nest's default 401: no body in the format of the contract (the review: "401 ... по подразбиране на Nest").
  @Get('unauthorized')
  unauthorized(): never {
    throw new UnauthorizedException();
  }

  // The review: "405 по подразбиране на Nest".
  @Get('method-not-allowed')
  methodNotAllowed(): never {
    throw new MethodNotAllowedException();
  }

  // The review: "413".
  @Get('payload-too-large')
  payloadTooLarge(): never {
    throw new PayloadTooLargeException();
  }

  // The review: "429".
  @Get('too-many-requests')
  tooManyRequests(): never {
    throw new HttpException('ThrottlerException: Too Many Requests', 429);
  }

  // The fix: "непознат 4xx да не става 500": a status no list knows.
  @Get('teapot')
  teapot(): never {
    throw new HttpException({ reason: 'probe' }, 418);
  }
}

@Module({ controllers: [ProbeHttpController] })
class ProbeHttpModule {}

const logged = { error: [] as unknown[] };
const probeLogger: LoggerService = {
  log: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
  verbose: () => undefined,
  error: (...args: unknown[]) => {
    logged.error.push(args);
  },
};

let app: INestApplication;
const base = `/api/v1/companies/${COMPANY_ID}/probe-http`;

beforeAll(async () => {
  app = await NestFactory.create(ProbeHttpModule, { logger: probeLogger });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

afterEach(() => {
  logged.error.length = 0;
  vi.restoreAllMocks();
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

function errorOf(body: unknown): { code: string; message: string } {
  const parsed = apiErrorSchema.safeParse(body);
  expect(parsed.success, `not in the error format of the contract: ${JSON.stringify(body)}`).toBe(true); // ADR-002 §8
  return parsed.success ? parsed.data.error : { code: '', message: '' };
}

describe('К1: an HttpException under 500 without a body of the contract', () => {
  test('К1: Nest default 401 answers 401 with UNAUTHENTICATED and a Bulgarian message, not 500', async () => {
    const res = await get('unauthorized');

    expect(res.status).toBe(401); // К1: "всеки статус ... под 500 да дава код"
    const error = errorOf(res.body);
    expect(error.code).toBe('UNAUTHENTICATED'); // К1 and К5: the code of 401 is UNAUTHENTICATED (auth.guard.ts:62)
    expect(error.message).toMatch(CYRILLIC); // К1: "и съобщение"; Речник: texts in Bulgarian
  });

  test.each([
    ['method-not-allowed', 405], // К1: "405 по подразбиране на Nest"
    ['payload-too-large', 413], // К1: "413"
    ['too-many-requests', 429], // К1: "429"
    ['teapot', 418], // К1: "непознат 4xx да не става 500"
  ])('К1: %s keeps its status %i with a code of ERROR_CODES and a message, not 500 INTERNAL_ERROR', async (path, status) => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await get(path);

    expect(res.status).toBe(status); // К1: "непознат 4xx да не става 500"
    const error = errorOf(res.body);
    expect(error.code).not.toBe('INTERNAL_ERROR'); // К1
    expect(ERROR_CODES as readonly string[]).toContain(error.code); // К1: "да дава код"; ADR-002 §8: codes are in shared
    expect(error.message).toMatch(CYRILLIC); // К1: "и съобщение"; Речник: texts in Bulgarian
    // К1: the review: "излиза като 500 INTERNAL_ERROR, записан в лога като грешка": a 4xx is no error of the server.
    expect(logged.error).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
