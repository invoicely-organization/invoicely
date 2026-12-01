import { uuidSchema } from '@invoicely/shared';
import { BadRequestException, Body, Controller, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../auth/index.js';
import { Jobs } from './jobs.js';

// The jobs that run by the clock, sent now: the route of the test stack only (registered by JobsModule when the api
// starts with INVOICELY_TEST_STACK=true, as the clock of INV-94; 404 on staging and in production). INV-86 К15:
// "Когато tasks.nightly се изпълни (тестът я вика направо)". No login, as the test clock.
const BY_HAND = ['tasks.nightly'] as const;

// The stack is one for all the scenarios: a test may send the night for its own companies only ({ companyIds }), so it
// does not refresh and check every company of the other scenarios. Without a body: every company, as the schedule.
const bodySchema = z.object({ companyIds: z.array(uuidSchema).min(1).optional() }).strict();

@Public()
@Controller('test/jobs')
export class TestJobsController {
  constructor(private readonly jobs: Jobs) {}

  @Post(':queue')
  @HttpCode(202)
  async send(@Param('queue') queue: string, @Body() body: unknown): Promise<{ queue: string }> {
    const known = BY_HAND.find((q) => q === queue);
    if (known === undefined) throw new NotFoundException();
    const parsed = bodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({ error: { code: 'VALIDATION_FAILED', message: 'Очаква се { "companyIds": [<uuid>] } или празно тяло' } });
    }
    await this.jobs.sendNow(known, parsed.data.companyIds === undefined ? null : { companyIds: parsed.data.companyIds });
    return { queue: known };
  }
}
