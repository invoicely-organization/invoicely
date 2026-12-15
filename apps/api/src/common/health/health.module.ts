import { type DynamicModule, Module } from '@nestjs/common';
import { DEPLOYED_COMMIT, HealthController } from './health.controller.js';

// The health checks; the commit GET /health shows comes from the checked configuration (common/config).
@Module({})
export class HealthModule {
  static forRoot(commit: string): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: DEPLOYED_COMMIT, useValue: commit }],
    };
  }
}
