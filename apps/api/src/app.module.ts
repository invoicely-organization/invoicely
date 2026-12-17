import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './common/auth/index.js';
import { ClockModule } from './common/clock/index.js';
import { type AppConfig, ConfigModule, DATABASE_POOL_MIN, DEFAULT_VIES_URL, DEFAULT_WEB_ORIGIN } from './common/config/index.js';
import { DbModule } from './common/db/index.js';
import { HealthModule } from './common/health/health.module.js';
import { JOBS_POLLING_SECONDS, JobsModule } from './common/jobs/index.js';
import { RegistryModule } from './common/registry/index.js';
import { AuditModule } from './modules/audit/index.js';
import { CompaniesModule } from './modules/companies/index.js';
import { CounterpartiesModule } from './modules/counterparties/index.js';
import { DocumentsModule } from './modules/documents/index.js';
import { FilesModule } from './modules/files/index.js';
import { FxModule } from './modules/fx/index.js';
import { InvoicingModule } from './modules/invoicing/index.js';
import { WorkspacesModule } from './modules/workspaces/index.js';

// The root module, built from the checked configuration. Feature modules (src/modules) are added here as tasks
// need them. AuthModule guards every route; a route without login is marked @Public(). Without `commit` (a test that
// builds the app from the two database addresses) the commit is "unknown", as readConfig gives it without
// RENDER_GIT_COMMIT.
// Without `viesUrl` the registry client asks the real VIES; without `webOrigin` the links of the invitations point to
// the web of `pnpm dev`. Without `jobsEnabled` the app takes no background job; pg-boss connects only when main.ts
// calls Jobs.start, so such a test still needs no database; without `jobsPollingSeconds` a worker asks for jobs every 2 s; without `databasePoolMin` the pool keeps
// 1 connection open; without `files` the storage is the one of an api without the key: the files answer 503; without
// `scan` no expense is scanned by the AI.
type OptionalConfig =
  | 'commit'
  | 'viesUrl'
  | 'webOrigin'
  | 'jobsEnabled'
  | 'jobsPollingSeconds'
  | 'databasePoolMin'
  | 'files'
  | 'scan';
type AppModuleConfig = Omit<AppConfig, OptionalConfig> & Partial<Pick<AppConfig, OptionalConfig>>;

@Module({})
export class AppModule {
  static forRoot(config: AppModuleConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config.databaseUrl, config.databasePoolMin ?? DATABASE_POOL_MIN),
        ClockModule,
        AuthModule,
        HealthModule.forRoot(config.commit ?? 'unknown'),
        ConfigModule.forRoot(config.webOrigin ?? DEFAULT_WEB_ORIGIN, config.scan ?? { scanner: 'off' }),
        RegistryModule.forRoot(config.viesUrl ?? DEFAULT_VIES_URL),
        JobsModule.forRoot({
          databaseUrl: config.databaseUrl,
          enabled: config.jobsEnabled ?? false,
          pollingSeconds: config.jobsPollingSeconds ?? JOBS_POLLING_SECONDS,
        }),
        WorkspacesModule,
        AuditModule,
        FilesModule.forRoot(config.files ?? { driver: 'supabase', supabaseUrl: null, secretKey: null }),
        FxModule,
        CompaniesModule,
        CounterpartiesModule,
        DocumentsModule,
        InvoicingModule,
      ],
    };
  }
}
