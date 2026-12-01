// INV-193 К3: the message of UNAUTHENTICATED is one constant in `@invoicely/shared`, next to INTERNAL_ERROR_MESSAGE and
// VALIDATION_FAILED_MESSAGE, and every 401 of the api (the auth guard, @CurrentUser() and the exception filter) answers
// with it; no source of apps/api writes the text a second time (the review warning on
// apps/api/src/common/errors/api-exception.filter.ts:23 of PR #24).
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - `@invoicely/shared` exports UNAUTHENTICATED_MESSAGE (packages/shared/src/api/errors.ts), named like the other two.
// - apps/api/src/common/auth/auth.guard.ts exports `AuthGuard` (constructor: Reflector, SupabaseJwtVerifier, LoginAudit);
//   ./index.ts exports `CurrentUser`; apps/api/src/common/errors/index.ts exports `ApiExceptionFilter`.
// The test replaces the text in `@invoicely/shared` with a probe text and checks that the api answers with it; the
// requests go through the HTTP handler of a small Nest app in process.
import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { Controller, Get, type INestApplication, Module, UnauthorizedException } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { ApiExceptionFilter } from '../errors/index.js';
import { AuthGuard } from './auth.guard.js';
import { CurrentUser } from './index.js';
import { LoginAudit } from './login-audit.js';
import { Public } from './public.decorator.js';
import { SupabaseJwtVerifier } from './supabase-jwt.verifier.js';

// Probe text: it is only in this test, so the api can answer with it only by reading it from @invoicely/shared.
const PROBE_UNAUTHENTICATED = 'Проба INV-193: нужен е вход от договора';

vi.mock('@invoicely/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, UNAUTHENTICATED_MESSAGE: 'Проба INV-193: нужен е вход от договора' };
});

@Controller('companies/:companyId/probe-login')
class ProbeLoginController {
  // Needs a login: the guard answers 401 without an Authorization header.
  @Get('guarded')
  guarded(): string {
    return 'ok';
  }

  // @Public(): no user, so @CurrentUser() answers 401.
  @Public()
  @Get('current-user')
  currentUser(@CurrentUser() user: unknown): unknown {
    return user;
  }

  // Nest's default 401 without a body of the contract: the filter gives it the code and the message.
  @Public()
  @Get('nest-default')
  nestDefault(): never {
    throw new UnauthorizedException();
  }
}

// The guard never reaches these without a token; they stand in for the real ones.
const verifierStub = { verify: () => Promise.reject(new Error('not used without a token')) };
const loginsStub = { record: () => Promise.resolve() };

@Module({
  controllers: [ProbeLoginController],
  providers: [
    { provide: SupabaseJwtVerifier, useValue: verifierStub },
    { provide: LoginAudit, useValue: loginsStub },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
class ProbeLoginModule {}

let app: INestApplication;
const base = '/api/v1/companies/0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d/probe-login';

beforeAll(async () => {
  app = await NestFactory.create(ProbeLoginModule, { logger: false });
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

describe('К3: the message of UNAUTHENTICATED is one constant of @invoicely/shared', () => {
  test('К3: @invoicely/shared exports UNAUTHENTICATED_MESSAGE with the text the api answers with today', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@invoicely/shared');
    // К3: the text the review quotes, „Нужен е вход“ (api-exception.filter.ts:23, auth.guard.ts:62,
    // current-user.decorator.ts:8); the fix moves it, it does not change it.
    expect(actual['UNAUTHENTICATED_MESSAGE']).toBe('Нужен е вход');
  });

  test.each([
    ['guarded', 'the auth guard (auth.guard.ts:62)'], // К3
    ['current-user', '@CurrentUser() (current-user.decorator.ts:8)'], // К3
    ['nest-default', 'the exception filter (api-exception.filter.ts:23)'], // К3
  ])('К3: a 401 from %s answers with UNAUTHENTICATED_MESSAGE of @invoicely/shared (%s)', async (path) => {
    const res = await get(path);
    const body = res.body as { error?: { code?: string; message?: string } } | undefined;

    expect(res.status).toBe(401); // INV-188 К5: UNAUTHENTICATED is 401
    expect(body?.error?.code).toBe('UNAUTHENTICATED'); // INV-188 К5
    expect(body?.error?.message).toBe(PROBE_UNAUTHENTICATED); // К3: "една константа в @invoicely/shared"
  });

  test('К3: no source of apps/api writes the text a second time', () => {
    // К3: "Текстът „Нужен е вход“ е на три места".
    const copies = sourcesUnder(apiSrc).filter((file) => readFileSync(file, 'utf8').includes('Нужен е вход'));
    expect(copies).toEqual([]);
  });
});
