import { type Job, jobParamsSchema, jobResultSchema } from '@invoicely/shared';
import { Controller, Get, Param } from '@nestjs/common';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../auth/index.js';
import { Database } from '../db/index.js';
import { AppError } from '../errors/index.js';
import { ZodValidationPipe } from '../validation/index.js';
import * as operations from './operations.repository.js';

// GET /api/v1/companies/{companyId}/jobs/{jobId} (ADR-002 §8 "Дълги операции"; the registry, getJob): the status of a
// long operation of the company; the screen polls it (ADR-001 §11). common never imports a module, so the access is
// checked here through the database (app.accessible_company_ids, the same function as the policies): without an access
// to the company the answer is 403 "Нямаш достъп до тази фирма", the same for a foreign and for a missing company.
@Controller('companies/:companyId/jobs')
export class JobsController {
  constructor(private readonly db: Database) {}

  @Get(':jobId')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(jobParamsSchema)) params: z.infer<typeof jobParamsSchema>,
  ): Promise<Job> {
    return this.db.withCompanyTx({ userId: user.id, companyId: params.companyId }, async (tx) => {
      if (!(await operations.companyAccessible(tx))) {
        throw new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази фирма' });
      }
      const op = await operations.findOperation(tx, params.jobId);
      if (op === null) throw new AppError({ code: 'NOT_FOUND', status: 404, message: 'Операцията не е намерена' });
      return { jobId: op.id, status: op.status, progress: op.progress, result: jobResultSchema.nullable().parse(op.result), error: op.error };
    });
  }
}
