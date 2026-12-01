import { BadRequestException, Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../auth/index.js';
import { Clock } from './clock.js';

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const setClockSchema = z.union([
  z.object({ now: z.string().regex(ISO_INSTANT) }).strict(),
  z.object({ advanceMs: z.number().int().positive() }).strict(),
]);

export interface ClockResponse {
  readonly now: string;
}

// The clock of the test stack (INV-94 К10). This controller is registered only when the api starts with
// INVOICELY_TEST_STACK=true (ClockModule.forRoot); on staging and in production the route does not exist and answers
// 404 (К11). No login: the scenarios set the time before anyone logs in.
@Public()
@Controller('test/clock')
export class TestClockController {
  constructor(private readonly clock: Clock) {}

  @Get()
  read(): ClockResponse {
    return { now: this.clock.now().toISOString() };
  }

  @Post()
  @HttpCode(200)
  change(@Body() body: unknown): ClockResponse {
    const parsed = setClockSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        error: { code: 'VALIDATION_FAILED', message: 'Очаква се { "now": "<ISO>" } или { "advanceMs": <ms> }' },
      });
    }
    if ('now' in parsed.data) this.clock.set(new Date(parsed.data.now));
    else this.clock.advance(parsed.data.advanceMs);
    return this.read();
  }
}
