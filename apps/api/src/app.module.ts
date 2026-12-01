import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './common/auth/index.js';
import type { AppConfig } from './common/config/index.js';
import { DbModule } from './common/db/index.js';
import { HealthModule } from './common/health/health.module.js';
import { WorkspacesModule } from './modules/workspaces/index.js';

// The root module, built from the checked configuration. Feature modules (src/modules, ADR-011) are added here as tasks
// need them. AuthModule guards every route; a route without login is marked @Public(). Without `commit` (a test that
// builds the app from the two database addresses) the commit is "unknown", as readConfig gives it without
// RENDER_GIT_COMMIT.
type AppModuleConfig = Omit<AppConfig, 'commit'> & Partial<Pick<AppConfig, 'commit'>>;

@Module({})
export class AppModule {
  static forRoot(config: AppModuleConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config.databaseUrl),
        AuthModule,
        HealthModule.forRoot(config.commit ?? 'unknown'),
        WorkspacesModule,
      ],
    };
  }
}
