import { Module } from '@nestjs/common';
import { WorkspacesModule } from '../workspaces/index.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { IssuedDocumentsService } from './issued-documents.service.js';

@Module({
  imports: [WorkspacesModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, IssuedDocumentsService],
  exports: [DocumentsService, IssuedDocumentsService],
})
export class DocumentsModule {}
