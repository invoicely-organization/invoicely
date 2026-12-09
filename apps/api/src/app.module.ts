import { type DynamicModule, Module } from '@nestjs/common';
import { AuthModule } from './common/auth/index.js';
import { ClockModule } from './common/clock/index.js';
import { type AppConfig, ConfigModule, DATABASE_POOL_MIN, DEFAULT_VIES_URL, DEFAULT_WEB_ORIGIN } from './common/config/index.js';
import { DbModule } from './common/db/index.js';
import { HealthModule } from './common/health/health.module.js';
import { CHECKS_DEBOUNCE_SECONDS, JOBS_POLLING_SECONDS, JobsModule } from './common/jobs/index.js';
import { RegistryModule } from './common/registry/index.js';
import { AuditModule } from './modules/audit/index.js';
import { ChecksModule } from './modules/checks/index.js';
import { CompaniesModule } from './modules/companies/index.js';
import { CounterpartiesModule } from './modules/counterparties/index.js';
import { DashboardModule } from './modules/dashboard/index.js';
import { DocumentsModule } from './modules/documents/index.js';
import { FilesModule } from './modules/files/index.js';
import { InvoicingModule } from './modules/invoicing/index.js';
import { TasksModule } from './modules/tasks/index.js';
import { WorkspacesModule } from './modules/workspaces/index.js';

// The root module, built from the checked configuration. Feature modules (src/modules, ADR-011) are added here as tasks
// need them. AuthModule guards every route; a route without login is marked @Public(). Without `commit` (a test that
// builds the app from the two database addresses) the commit is "unknown", as readConfig gives it without
// RENDER_GIT_COMMIT; without `testStack` the clock is the system clock and the test-only routes do not exist (INV-94 К11).
// Without `viesUrl` the registry client asks the real VIES; without `webOrigin` the links of the invitations point to
// the web of `pnpm dev`. Without `jobsEnabled` the app takes no background job; pg-boss connects only when main.ts
// calls Jobs.start, so such a test still needs no database; without `checksDebounceSeconds` checks.run starts 30 s
// after a change; without `jobsPollingSeconds` a worker asks for jobs every 2 s; without `databasePoolMin` the pool keeps
// 1 connection open; without `files` the storage is the one of an api without the key: the files answer 503 (INV-125).
type OptionalConfig =
  | 'commit'
  | 'testStack'
  | 'viesUrl'
  | 'webOrigin'
  | 'jobsEnabled'
  | 'checksDebounceSeconds'
  | 'jobsPollingSeconds'
  | 'databasePoolMin'
  | 'files';
type AppModuleConfig = Omit<AppConfig, OptionalConfig> & Partial<Pick<AppConfig, OptionalConfig>>;

@Module({})
export class AppModule {
  static forRoot(config: AppModuleConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config.databaseUrl, config.databasePoolMin ?? DATABASE_POOL_MIN),
        ClockModule.forRoot(config.testStack ?? false),
        AuthModule,
        HealthModule.forRoot(config.commit ?? 'unknown'),
        ConfigModule.forRoot(config.webOrigin ?? DEFAULT_WEB_ORIGIN),
        RegistryModule.forRoot(config.viesUrl ?? DEFAULT_VIES_URL),
        JobsModule.forRoot({
          databaseUrl: config.databaseUrl,
          enabled: config.jobsEnabled ?? false,
          checksDebounceSeconds: config.checksDebounceSeconds ?? CHECKS_DEBOUNCE_SECONDS,
          pollingSeconds: config.jobsPollingSeconds ?? JOBS_POLLING_SECONDS,
          testStack: config.testStack ?? false,
        }),
        WorkspacesModule,
        AuditModule,
        FilesModule.forRoot(config.files ?? { driver: 'supabase', supabaseUrl: null, secretKey: null }),
        CompaniesModule,
        CounterpartiesModule,
        DocumentsModule,
        InvoicingModule,
        TasksModule,
        ChecksModule,
        DashboardModule,
      ],
    };
  }
}
