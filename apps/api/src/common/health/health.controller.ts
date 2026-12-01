import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/index.js';
import { Database } from '../db/index.js';

// The commit the api runs (RENDER_GIT_COMMIT, or "unknown"), given by HealthModule.forRoot.
export const DEPLOYED_COMMIT = Symbol('DEPLOYED_COMMIT');

// Outside /api/v1 on purpose. GET /health: the process is up (liveness) and the commit it runs, so a smoke run after a
// deploy knows the new code is there (INV-98). GET /health/ready: the database answers, 503 when it does not
// (ADR-013 "Логове и наблюдение").
@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: Database,
    @Inject(DEPLOYED_COMMIT) private readonly commit: string,
  ) {}

  @Get()
  check(): { status: 'ok'; commit: string } {
    return { status: 'ok', commit: this.commit };
  }

  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    if (await this.db.ping()) return { status: 'ok' };
    throw new ServiceUnavailableException({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Базата не отговаря. Опитай пак.' },
    });
  }
}
