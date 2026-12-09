import { Controller, Get, Headers, Param, UseGuards } from '@nestjs/common';
import { type FileDownloadUrl, fileParamsSchema } from '@invoicely/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { FilesService } from './files.service.js';

// The route getFileDownloadUrl of the registry (packages/shared/src/api/reference.ts; ADR-002 §9). A thin handler
// (ADR-002 §3): the input by the schema of the registry, then FilesService. It needs an access to the company (the
// guard; else 403, К6).
@Controller()
@UseGuards(CompanyAccessGuard)
export class FilesController {
  constructor(private readonly files: FilesService) {}

  // `host` is the address the request came to: the local driver signs an address of this api with it. Storage of
  // Supabase signs its own address.
  @Get('companies/:companyId/files/:fileId/download-url')
  downloadUrl(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(fileParamsSchema)) params: z.infer<typeof fileParamsSchema>,
    @Headers('host') host: string,
  ): Promise<FileDownloadUrl> {
    return this.files.downloadUrl(user, params.companyId, params.fileId, `http://${host}`);
  }
}
