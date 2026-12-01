// INV-106 К5 and К6: input checked by the schema, and one exception filter that answers in the error format of the
// contract (ADR-002 §8 "Грешки", §11: "Грешките са AppError с код от shared; непознатите грешки стават 500 без детайли
// навън").
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - packages/shared (`@invoicely/shared`) exports `ERROR_CODES`, an array of the error codes.
// - apps/api/src/common/errors/index.ts exports `AppError` (`new AppError({ code, status, message, details? })`, `code`
//   from ERROR_CODES, `message` in Bulgarian) and `ApiExceptionFilter`, the one exception filter (no constructor
//   arguments), which the app registers globally.
// - apps/api/src/common/validation/index.ts exports `ZodValidationPipe` (`new ZodValidationPipe(schema)`), the check of
//   the input with a schema of the registry: nestjs-zod's pipe or a thin own pipe (Agent notes); its failure goes
//   through ApiExceptionFilter.
// The test builds a small Nest app with a probe controller and sends real HTTP requests to it.
import 'reflect-metadata';
import { Body, Controller, Get, type INestApplication, Module, Param, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ERROR_CODES } from '@invoicely/shared';
import { ZodValidationPipe } from '../validation/index.js';
import { ApiExceptionFilter, AppError } from './index.js';

// A made-up invoice body, as a "Договор" route would describe it (ADR-002 §8: cents, basis points, 10-digit numbers).
const issueInvoiceBody = z.object({
  number: z.string().regex(/^\d{10}$/),
  counterpartyEik: z.string().regex(/^\d{9}$/),
  documentDate: z.iso.date(),
  lines: z
    .array(z.object({ description: z.string().min(1), netCents: z.int(), vatRateBp: z.int() }))
    .min(1),
});

const COMPANY_ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';
// The text of an unknown error that must never go out (К6: "без детайли навън").
const SECRET = 'connect ECONNREFUSED 10.20.30.40:5432 user=app_api password=Pirin-2026';
const LOCKED_MESSAGE = 'Октомври 2026 е заключен. Отключи месеца, за да запишеш промени.';

@Controller('companies/:companyId/probe-invoices')
class ProbeInvoicesController {
  @Post()
  issue(@Param('companyId') companyId: string, @Body(new ZodValidationPipe(issueInvoiceBody)) body: unknown): unknown {
    return { companyId, body };
  }

  @Post('locked')
  locked(): never {
    throw new AppError({ code: 'PERIOD_LOCKED', status: 422, message: LOCKED_MESSAGE });
  }

  @Get('unknown')
  unknown(): never {
    throw new Error(SECRET);
  }
}

@Module({ controllers: [ProbeInvoicesController] })
class ProbeModule {}

let app: INestApplication;
let base: string;

beforeAll(async () => {
  app = await NestFactory.create(ProbeModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1/companies/${COMPANY_ID}/probe-invoices`;
});

afterAll(async () => {
  await app?.close();
});

async function post(url: string, body: unknown): Promise<{ status: number; body: unknown; text: string }> {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as unknown, text };
}

const validInvoice = {
  number: '0000000151',
  counterpartyEik: '204567893',
  documentDate: '2026-10-31',
  lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 100000, vatRateBp: 2000 }],
};

describe('К5: a body that does not pass the schema', () => {
  test('К5: a valid body passes the check', async () => {
    const res = await post(base, validInvoice);
    expect(res.status).toBe(201);
  });

  test('К5: 400 with VALIDATION_FAILED, "Има грешки във формата" and the fields with path, code and message', async () => {
    const res = await post(base, {
      ...validInvoice,
      lines: [{ description: 'Счетоводно обслужване за октомври 2026', netCents: 1000.5, vatRateBp: 2000 }],
    });

    expect(res.status).toBe(400); // К5
    expect(res.body).toEqual({
      error: {
        code: 'VALIDATION_FAILED', // К5
        message: 'Има грешки във формата', // К5
        details: {
          fields: [
            {
              path: 'lines.0.netCents', // К5 and ADR-001 §11: the path is the name of the field in the form
              code: expect.stringMatching(/\S/), // К5: "code": "…"
              message: expect.stringMatching(/\S/), // К5: "message": "…"
            },
          ],
        },
      },
    });
  });

  test('К5: every wrong field is in details.fields', async () => {
    const res = await post(base, { ...validInvoice, number: '151', counterpartyEik: 'BG204567893' });

    expect(res.status).toBe(400); // К5
    const fields = (res.body as { error: { details: { fields: { path: string }[] } } }).error.details.fields;
    expect(fields.map((f) => f.path).sort()).toEqual(['counterpartyEik', 'number']); // К5
  });
});

describe('К6: AppError and an unknown error', () => {
  test('К6: AppError PERIOD_LOCKED with status 422 answers 422 with the same code and the Bulgarian message', async () => {
    const res = await post(`${base}/locked`, {});

    expect(res.status).toBe(422); // К6
    expect(res.body).toMatchObject({ error: { code: 'PERIOD_LOCKED', message: LOCKED_MESSAGE } }); // К6
  });

  test('К6: an unknown error is 500 INTERNAL_ERROR without details out', async () => {
    const res = await fetch(`${base}/unknown`);
    const text = await res.text();
    const body = JSON.parse(text) as { error: { code: string; message: string; details?: unknown } };

    expect(res.status).toBe(500); // К6
    expect(body.error.code).toBe('INTERNAL_ERROR'); // К6
    expect(body.error.message).toMatch(/\S/); // ADR-002 §8: every error has a message
    expect(body.error.details).toBeUndefined(); // К6: "без детайли навън"
    expect(text).not.toContain('ECONNREFUSED'); // К6
    expect(text).not.toContain('Pirin-2026'); // К6
    expect(text).not.toMatch(/at \S+ \(/); // К6: no stack trace
  });

  test('К6: ERROR_CODES has the codes of the task', () => {
    // Agent notes: "Кодовете в ERROR_CODES тук".
    expect([...ERROR_CODES]).toEqual(
      expect.arrayContaining([
        'VALIDATION_FAILED',
        'VERSION_CONFLICT',
        'IDEMPOTENCY_KEY_REQUIRED',
        'IDEMPOTENCY_KEY_REUSED',
        'PERIOD_LOCKED',
        'FORBIDDEN',
        'NOT_FOUND',
        'INTERNAL_ERROR',
      ]),
    );
  });
});
