import { Controller, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { Public } from '../auth/index.js';
import { Jobs } from './jobs.js';

// The jobs that run by the clock, sent now: the route of the test stack only (registered by JobsModule when the api
// starts with INVOICELY_TEST_STACK=true, as the clock of INV-94; 404 on staging and in production). INV-86 К15:
// "Когато tasks.nightly се изпълни (тестът я вика направо)". No login, as the test clock.
const BY_HAND = ['tasks.nightly'] as const;

@Public()
@Controller('test/jobs')
export class TestJobsController {
  constructor(private readonly jobs: Jobs) {}

  @Post(':queue')
  @HttpCode(202)
  async send(@Param('queue') queue: string): Promise<{ queue: string }> {
    const known = BY_HAND.find((q) => q === queue);
    if (known === undefined) throw new NotFoundException();
    await this.jobs.sendNow(known);
    return { queue: known };
  }
}
