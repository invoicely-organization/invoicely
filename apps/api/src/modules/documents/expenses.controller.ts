import {
  Body,
  type CallHandler,
  Controller,
  type ExecutionContext,
  Get,
  Headers,
  HttpCode,
  Injectable,
  type NestInterceptor,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  type Type,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  EXPENSE_FILE_MAX_BYTES,
  type Expense,
  type PendingExpenses,
  companyParamsSchema,
  dismissExpenseProblemSchema,
  rescanExpenseSchema,
  expenseParamsSchema,
  updateExpenseSchema,
} from '@invoicely/shared';
import type { Observable } from 'rxjs';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth/index.js';
import { requireIdempotencyKey } from '../../common/idempotency/index.js';
import { ZodValidationPipe } from '../../common/validation/index.js';
import { CompanyAccessGuard } from '../workspaces/index.js';
import { ExpensesService, fileTooLarge } from './expenses.service.js';

// The file of the field `file` of a multipart body, as multer gives it, in memory.
interface MultipartFile {
  readonly buffer: Buffer;
  readonly originalname: string;
}

// One file in the field `file`, up to 20 MB, kept in memory until the service stores it. The name of the file is read
// as UTF-8 (a browser sends it so; multer would read it as Latin-1 and spoil a name in Cyrillic).
const OneFile: Type<NestInterceptor> = FileInterceptor('file', { limits: { fileSize: EXPENSE_FILE_MAX_BYTES, files: 1 }, defParamCharset: 'utf8' });

// A file over the limit is the refusal of the contract (400 FILE_TOO_LARGE, with its text), not the 413 of Nest.
@Injectable()
class ExpenseFileInterceptor extends OneFile {
  override async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) throw fileTooLarge();
      throw error;
    }
  }
}

// The routes uploadExpense, listPendingExpenses, getExpense, updateExpense, dismissExpenseProblem and rescanExpense of
// the registry (packages/shared/src/api/expenses.ts). Thin handlers; every route needs an access to the company (the guard; else 403).
@Controller('companies/:companyId/expenses')
@UseGuards(CompanyAccessGuard)
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Post()
  @HttpCode(200)
  @UseInterceptors(ExpenseFileInterceptor)
  upload(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @UploadedFile() file: MultipartFile | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<unknown> {
    const key = requireIdempotencyKey(idempotencyKey);
    return this.expenses.upload(user, params.companyId, file === undefined ? null : { bytes: file.buffer, originalName: file.originalname }, key);
  }

  // `host` is the address the request came to: the local driver of the files signs an address of this api with it.
  @Get('pending')
  pending(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Headers('host') host: string,
  ): Promise<PendingExpenses> {
    return this.expenses.pending(user, params.companyId, `http://${host}`);
  }

  @Get(':expenseId')
  get(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.get(user, params.companyId, params.expenseId, `http://${host}`);
  }

  @Patch(':expenseId')
  update(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(updateExpenseSchema)) body: z.infer<typeof updateExpenseSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.update(user, params.companyId, params.expenseId, body, `http://${host}`);
  }

  @Post(':expenseId/dismissals')
  @HttpCode(200)
  dismiss(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(dismissExpenseProblemSchema)) body: z.infer<typeof dismissExpenseProblemSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.dismiss(user, params.companyId, params.expenseId, body, `http://${host}`);
  }

  @Post(':expenseId/rescan')
  @HttpCode(200)
  rescan(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(rescanExpenseSchema)) body: z.infer<typeof rescanExpenseSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.rescan(user, params.companyId, params.expenseId, body, `http://${host}`);
  }
}
