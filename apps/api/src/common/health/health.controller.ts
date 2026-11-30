import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/index.js';
import { Database } from '../db/index.js';

// Outside /api/v1 on purpose. GET /health: the process is up (liveness). GET /health/ready: the database answers, 503
// when it does not (ADR-013 "Логове и наблюдение").
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    if (await this.db.ping()) return { status: 'ok' };
    throw new ServiceUnavailableException({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Базата не отговаря. Опитай пак.' },
    });
  }
}
