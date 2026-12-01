import { Module } from '@nestjs/common';
import { CompanyAccessGuard } from './company-access.guard.js';
import { WorkspacesController } from './workspaces.controller.js';
import { WorkspacesService } from './workspaces.service.js';

@Module({
  controllers: [WorkspacesController],
  providers: [WorkspacesService, CompanyAccessGuard],
  exports: [WorkspacesService, CompanyAccessGuard],
})
export class WorkspacesModule {}
