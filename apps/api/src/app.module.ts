import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './common/auth/index.js';
import { ClockModule } from './common/clock/index.js';
import type { AppConfig } from './common/config/index.js';
import { DbModule } from './common/db/index.js';
import { HealthModule } from './common/health/health.module.js';
import { WorkspacesModule } from './modules/workspaces/index.js';

// The root module, built from the checked configuration. Feature modules (src/modules, ADR-011) are added here as tasks
// need them. AuthModule guards every route; a route without login is marked @Public(). Without `commit` (a test that
// builds the app from the two database addresses) the commit is "unknown", as readConfig gives it without
// RENDER_GIT_COMMIT; without `testStack` the clock is the system clock and the test-only routes do not exist (INV-94 К11).
type AppModuleConfig = Omit<AppConfig, 'commit' | 'testStack'> & Partial<Pick<AppConfig, 'commit' | 'testStack'>>;

@Module({})
export class AppModule {
  static forRoot(config: AppModuleConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config.databaseUrl),
        ClockModule.forRoot(config.testStack ?? false),
        AuthModule,
        HealthModule.forRoot(config.commit ?? 'unknown'),
        WorkspacesModule,
      ],
    };
  }
}
