// INV-221 К18 and К19 (and the rules of К15–К17 at the level of the api): the access to a company is read in the
// transaction of the work, not in one of its own. A small Nest app with the real guard, the real interceptor and the
// real Database over a made-up pool that writes down every statement; the requests go through the HTTP handler in
// process. The same rules against a real database are in e2e/scenarios/inv221-survur.spec.ts.
import 'reflect-metadata';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Body, type CanActivate, Controller, type ExecutionContext, Get, type INestApplication, Inject, Module, Param, Post, UseGuards } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { Database, DbModule } from '../../common/db/index.js';
import { ApiExceptionFilter } from '../../common/errors/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from './company-access.guard.js';

const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
const USER_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5e';

// What the made-up database holds and what it was asked.
const db = vi.hoisted(() => ({ role: null as string | null, statements: [] as string[], connects: 0 }));

vi.mock('pg', () => {
  class Pool {
    on(): this {
      return this;
    }
    connect(): Promise<unknown> {
      db.connects += 1;
      return Promise.resolve({
        query: (text: string) => {
          db.statements.push(text);
          const rows = text.includes('app.company_access') ? [{ role: db.role }].filter((r) => r.role !== null || text.includes('set_config')) : [];
          return Promise.resolve({ rows });
        },
        release: () => undefined,
      });
    }
    end(): Promise<void> {
      return Promise.resolve();
    }
  }
  return { Pool };
});

class ProbeAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    context.switchToHttp().getRequest<{ authUser?: unknown }>().authUser = { id: USER_ID, email: 'maria@kantora-a.test' };
    return true;
  }
}

const body = z.object({ name: z.string().min(1) });

@Controller('companies/:companyId/probe')
@UseGuards(ProbeAuthGuard, CompanyAccessGuard)
class ProbeController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Get()
  list(@Param('companyId') companyId: string): Promise<{ items: unknown[] }> {
    return this.database.withCompanyTx({ userId: USER_ID, companyId }, async (tx) => ({ items: await tx.query('select 1 as the_work') }));
  }

  @Post()
  add(@Param('companyId') companyId: string, @Body(new ZodValidationPipe(body)) input: z.infer<typeof body>): Promise<{ name: string }> {
    return this.database.withCompanyTx({ userId: USER_ID, companyId }, async (tx) => {
      await tx.query('insert into the_work values ($1)', [input.name]);
      return { name: input.name };
    });
  }

  // A route written by mistake without any transaction of the user: nothing has read the access.
  @Get('no-transaction')
  noTransaction(): { secret: string } {
    return { secret: 'the data of the company' };
  }

  // A route that does its work outside a transaction of the company (as the check in VIES).
  @Post('outside')
  async outside(@Param('companyId') companyId: string): Promise<{ asked: boolean }> {
    await this.database.withCompanyTx({ userId: USER_ID, companyId }, (tx) => tx.query('select 1 as before_the_work'));
    db.statements.push('the work outside');
    return { asked: true };
  }
}

@Module({ imports: [DbModule.forRoot('postgresql://probe.invalid/probe', 1)], controllers: [ProbeController], providers: [CompanyAccessGuard] })
class ProbeModule {}

let app: INestApplication;

beforeAll(async () => {
  app = await NestFactory.create(ProbeModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

beforeEach(() => {
  db.role = null;
  db.statements = [];
  db.connects = 0;
});

function call(method: string, path: string, json?: unknown): Promise<{ status: number; body: unknown }> {
  const handler = app.getHttpAdapter().getInstance() as (req: IncomingMessage, res: ServerResponse) => void;
  return new Promise((done) => {
    const req = new IncomingMessage(new Socket());
    const text = json === undefined ? '' : JSON.stringify(json);
    req.method = method;
    req.url = `/api/v1${path}`;
    req.headers = { host: 'localhost', ...(json === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }) };
    if (json !== undefined) req.push(text);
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
      const answer = Buffer.concat(chunks).toString('utf8');
      done({ status: res.statusCode, body: answer === '' ? undefined : (JSON.parse(answer) as unknown) });
      return res;
    }) as ServerResponse['end'];
    handler(req, res);
  });
}

const FORBIDDEN = { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' };
const errorOf = (body: unknown): unknown => {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  return { code: error?.code, message: error?.message };
};
const count = (what: string): number => db.statements.filter((s) => s === what).length;
const worked = (): boolean => db.statements.some((s) => s.includes('the_work') || s === 'the work outside');

describe('INV-221: the access to a company is read in the transaction of the work', () => {
  test('К19: a read by an accountant with an access opens exactly one transaction, and the role is read in it before the work', async () => {
    db.role = 'accountant';
    const res = await call('GET', `/companies/${COMPANY_ID}/probe`);

    expect(res.status).toBe(200);
    expect(db.connects).toBe(1); // К19: "точно една транзакция"
    expect(count('begin')).toBe(1);
    expect(count('commit')).toBe(1);
    const role = db.statements.findIndex((s) => s.includes('app.company_access'));
    const work = db.statements.findIndex((s) => s.includes('the_work'));
    expect(role).toBeGreaterThan(0);
    expect(work).toBeGreaterThan(role); // the role is read before the work
    // The role comes with the setting of the workspace: no trip to the database of its own.
    expect(db.statements[role]).toContain("set_config('app.workspace_id'");
    expect(db.statements).toHaveLength(5); // begin, the settings, the workspace with the role, the work, commit
  });

  test('К18: an address whose companyId is not a UUID is 403 and nothing goes to the database', async () => {
    db.role = 'accountant';
    for (const [method, id] of [['GET', 'not-a-uuid'], ['POST', '123'], ['GET', `${COMPANY_ID}x`]] as const) {
      const res = await call(method, `/companies/${id}/probe`, method === 'POST' ? { name: 'x' } : undefined);
      expect(res.status).toBe(403);
      expect(errorOf(res.body)).toEqual(FORBIDDEN);
    }
    expect(db.connects).toBe(0); // К18: "към базата не тръгва заявка"
    expect(db.statements).toEqual([]);
  });

  test('К15: without an access a read, a change with a valid body and a change with an invalid body are 403, and the work never starts', async () => {
    for (const [method, json] of [['GET', undefined], ['POST', { name: 'Сметка' }], ['POST', { name: '' }], ['POST', undefined]] as const) {
      db.statements = [];
      const res = await call(method, `/companies/${COMPANY_ID}/probe`, json);
      expect(res.status, `${method} ${JSON.stringify(json)}`).toBe(403);
      expect(errorOf(res.body)).toEqual(FORBIDDEN); // К15: "същото тяло както днес"
      expect(worked()).toBe(false);
      expect(count('commit')).toBe(0); // the transaction that met no access is rolled back
      expect(count('rollback')).toBe(1);
    }
  });

  test('К15: an accountant with an access still gets the 400 of his invalid body', async () => {
    db.role = 'accountant';
    const res = await call('POST', `/companies/${COMPANY_ID}/probe`, { name: '' });
    expect(res.status).toBe(400);
    expect(worked()).toBe(false);
  });

  test('К16: a company_owner reads (200) and may not change (403, no work)', async () => {
    db.role = 'company_owner';
    expect((await call('GET', `/companies/${COMPANY_ID}/probe`)).status).toBe(200);
    db.statements = [];
    const res = await call('POST', `/companies/${COMPANY_ID}/probe`, { name: 'Сметка' });
    expect(res.status).toBe(403);
    expect(errorOf(res.body)).toEqual(FORBIDDEN);
    expect(worked()).toBe(false);
  });

  test('К17: the access is read at every request: after it is taken away the next request is 403', async () => {
    db.role = 'accountant';
    expect((await call('GET', `/companies/${COMPANY_ID}/probe`)).status).toBe(200);
    db.role = null;
    expect((await call('GET', `/companies/${COMPANY_ID}/probe`)).status).toBe(403);
  });

  test('т. 7: a route that answers without a transaction of the user never sends its answer, with or without an access', async () => {
    for (const role of ['accountant', null]) {
      db.role = role;
      const res = await call('GET', `/companies/${COMPANY_ID}/probe/no-transaction`);
      expect(res.status).toBe(role === null ? 403 : 500);
      expect(JSON.stringify(res.body)).not.toContain('the data of the company');
    }
  });

  test('К20: a route that works outside a transaction of the company reads the access before that work', async () => {
    const refused = await call('POST', `/companies/${COMPANY_ID}/probe/outside`);
    expect(refused.status).toBe(403);
    expect(worked()).toBe(false); // К20: "към VIES не тръгва заявка"
    db.role = 'accountant';
    const done = await call('POST', `/companies/${COMPANY_ID}/probe/outside`);
    expect(done.status).toBe(201);
    expect(worked()).toBe(true);
  });
});
