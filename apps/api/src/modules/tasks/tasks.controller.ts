import { type CompanyState, companyParamsSchema, type DeadlineList, type TaskList } from '@invoicely/shared';
import { Controller, Get, Headers, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { TasksService } from './tasks.service.js';

type CompanyParams = z.infer<typeof companyParamsSchema>;

// Thin handlers (ADR-002 §3) of the routes of the registry listDeadlines, listTasks, getCompanyState and refreshCompany
// (packages/shared tasks.ts): check the input, call TasksService. Every route is under /companies/{companyId}, behind
// the access guard: without an access to the company the answer is 403 (К14).
@Controller('companies/:companyId')
@UseGuards(CompanyAccessGuard)
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get('deadlines')
  deadlines(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams): Promise<DeadlineList> {
    return this.tasks.listDeadlines(user, params.companyId);
  }

  @Get('tasks')
  list(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams): Promise<TaskList> {
    return this.tasks.listTasks(user, params.companyId);
  }

  @Get('state')
  state(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams): Promise<CompanyState> {
    return this.tasks.state(user, params.companyId);
  }

  // „Провери сега“ with Idempotency-Key: 202 { jobId }.
  @Post('refresh')
  @HttpCode(202)
  refresh(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: CompanyParams,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.tasks.requestRefresh(user, params.companyId, key);
  }
}
