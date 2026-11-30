import { Module } from '@nestjs/common';
import { AuthModule } from './common/auth/index.js';
import { HealthModule } from './common/health/health.module.js';
import { WorkspacesModule } from './modules/workspaces/index.js';

// The root module. Feature modules (src/modules, ADR-011) are added here as tasks need them. AuthModule guards every
// route; a route without login is marked @Public().
@Module({ imports: [AuthModule, HealthModule, WorkspacesModule] })
export class AppModule {}
