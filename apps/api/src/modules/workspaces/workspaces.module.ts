import { type DynamicModule, Module } from '@nestjs/common';
import { WorkspacesController } from './workspaces.controller.js';
import { WEB_ORIGIN, WorkspacesService } from './workspaces.service.js';

// The module of the workspace, its members and invitations (ADR-011 workspaces). `webOrigin` is the address of the web
// the link of an invitation points to (INV-85).
@Module({})
export class WorkspacesModule {
  static forRoot(webOrigin: string): DynamicModule {
    return {
      module: WorkspacesModule,
      controllers: [WorkspacesController],
      providers: [WorkspacesService, { provide: WEB_ORIGIN, useValue: webOrigin }],
      exports: [WorkspacesService],
    };
  }
}
