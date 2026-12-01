// INV-188 К2: the api takes INTERNAL_ERROR_MESSAGE and VALIDATION_FAILED_MESSAGE from `@invoicely/shared` and writes
// neither text a second time, so a change of the text in the contract changes the api too (the review warning on
// api-exception.filter.ts:14 and common/validation/index.ts:6 of PR #21; Agent notes of INV-106: "не прави втори списък").
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `@invoicely/shared` exports INTERNAL_ERROR_MESSAGE and VALIDATION_FAILED_MESSAGE (packages/shared/src/api/errors.ts).
// - apps/api/src/common/errors/index.ts exports `ApiExceptionFilter`; apps/api/src/common/validation/index.ts exports
//   `ZodValidationPipe` (`new ZodValidationPipe(schema)`), as in INV-106.
// The test replaces the two texts in `@invoicely/shared` with probe texts and checks that the api answers with them;
// the requests go through the HTTP handler of a small Nest app in process.
import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { Body, Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ZodValidationPipe } from '../validation/index.js';
import { ApiExceptionFilter } from './index.js';

// Probe texts: they are only in this test, so the api can answer with them only by reading them from @invoicely/shared.
const PROBE_INTERNAL = 'Проба INV-188: вътрешна грешка от договора';
const PROBE_VALIDATION = 'Проба INV-188: грешки във формата от договора';

vi.mock('@invoicely/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    INTERNAL_ERROR_MESSAGE: 'Проба INV-188: вътрешна грешка от договора',
    VALIDATION_FAILED_MESSAGE: 'Проба INV-188: грешки във формата от договора',
  };
});

const invoiceBody = z.object({ number: z.string().regex(/^\d{10}$/), counterpartyEik: z.string().regex(/^\d{9}$/) });

@Controller('companies/:companyId/probe-messages')
class ProbeMessagesController {
  @Post()
  issue(@Body(new ZodValidationPipe(invoiceBody)) body: unknown): unknown {
    return body;
  }

  @Get('unknown')
  unknown(): never {
    throw new Error('connect ECONNREFUSED 10.20.30.40:5432');
  }
}

@Module({ controllers: [ProbeMessagesController] })
class ProbeMessagesModule {}

let app: INestApplication;
const base = '/api/v1/companies/0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d/probe-messages';

beforeAll(async () => {
  app = await NestFactory.create(ProbeMessagesModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

// One request through the whole Nest app in process, without a port (the sandbox of the agents does not allow binding
// one): the request goes to the Express handler of the app, the answer is what the app ends the response with.
function send(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const handler = app.getHttpAdapter().getInstance() as (req: IncomingMessage, res: ServerResponse) => void;
  return new Promise((done) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = new IncomingMessage(new Socket());
    req.method = method;
    req.url = path;
    req.headers =
      payload === undefined
        ? { host: 'localhost' }
        : { host: 'localhost', 'content-type': 'application/json', 'content-length': String(payload.length) };
    if (payload !== undefined) req.push(payload);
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

// apps/api builds to CommonJS, so the folder of this file is __dirname (Vitest gives it too).
const apiSrc = resolve(__dirname, '../..');

function sourcesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourcesUnder(p));
    else if (/\.ts$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p);
  }
  return out;
}

describe('К2: the messages of the contract come from @invoicely/shared', () => {
  test('К2: an unknown error answers with INTERNAL_ERROR_MESSAGE of @invoicely/shared', async () => {
    const res = await send('GET', `${base}/unknown`);
    const body = res.body as { error: { code: string; message: string } };

    expect(res.status).toBe(500); // INV-106 К6
    expect(body.error.code).toBe('INTERNAL_ERROR'); // INV-106 К6
    expect(body.error.message).toBe(PROBE_INTERNAL); // К2: "да импортират константите от @invoicely/shared"
  });

  test('К2: a body that fails the schema answers with VALIDATION_FAILED_MESSAGE of @invoicely/shared', async () => {
    const res = await send('POST', base, { number: '417', counterpartyEik: '204567893' });
    const body = res.body as { error: { code: string; message: string } };

    expect(res.status).toBe(400); // INV-106 К5
    expect(body.error.code).toBe('VALIDATION_FAILED'); // INV-106 К5
    expect(body.error.message).toBe(PROBE_VALIDATION); // К2: "да импортират константите от @invoicely/shared"
  });

  test('К2: no source of apps/api writes either text a second time', () => {
    // К2: the texts of packages/shared/src/api/errors.ts:30-31, as the review quotes them.
    const texts = ['Нещо се обърка при нас. Опитай пак след малко.', 'Има грешки във формата'];
    const copies = sourcesUnder(apiSrc).flatMap((file) =>
      texts.filter((t) => readFileSync(file, 'utf8').includes(t)).map((t) => `${file}: "${t}"`),
    );
    expect(copies).toEqual([]); // К2: "написан втори път"
  });
});
