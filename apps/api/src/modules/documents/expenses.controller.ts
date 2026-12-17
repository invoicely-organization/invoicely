import {
  Body,
  type CallHandler,
  Controller,
  Delete,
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
  Query,
  type Type,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  type ConfirmedExpenses,
  EXPENSE_FILE_MAX_BYTES,
  type Expense,
  type PendingExpenses,
  companyParamsSchema,
  confirmExpenseSchema,
  dismissExpenseProblemSchema,
  rescanExpenseSchema,
  expenseParamsSchema,
  expenseVersionSchema,
  moveExpenseSchema,
  rejectExpenseSchema,
  listQuerySchema,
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

// The routes uploadExpense, listConfirmedExpenses, listPendingExpenses, getExpense, updateExpense, dismissExpenseProblem,
// confirmExpense, rescanExpense, rejectExpense, reopenExpense, deleteExpense and moveExpense of the registry (packages/shared/src/api/expenses.ts). Thin handlers; every route needs an access to the company (the guard; else 403).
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

  @Get()
  confirmed(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(companyParamsSchema)) params: z.infer<typeof companyParamsSchema>,
    @Query(new ZodValidationPipe(listQuerySchema)) query: z.infer<typeof listQuerySchema>,
  ): Promise<ConfirmedExpenses> {
    return this.expenses.confirmed(user, params.companyId, query);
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

  @Post(':expenseId/confirmation')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(confirmExpenseSchema)) body: z.infer<typeof confirmExpenseSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.confirm(user, params.companyId, params.expenseId, body, `http://${host}`);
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

  @Post(':expenseId/rejection')
  @HttpCode(200)
  reject(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(rejectExpenseSchema)) body: z.infer<typeof rejectExpenseSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.reject(user, params.companyId, params.expenseId, body, `http://${host}`);
  }

  @Post(':expenseId/reopening')
  @HttpCode(200)
  reopen(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(expenseVersionSchema)) body: z.infer<typeof expenseVersionSchema>,
    @Headers('host') host: string,
  ): Promise<Expense> {
    return this.expenses.reopen(user, params.companyId, params.expenseId, body, `http://${host}`);
  }

  @Delete(':expenseId')
  @HttpCode(204)
  delete(@CurrentUser() user: AuthUser, @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>): Promise<void> {
    return this.expenses.delete(user, params.companyId, params.expenseId);
  }

  @Post(':expenseId/move')
  @HttpCode(200)
  move(
    @CurrentUser() user: AuthUser,
    @Param(new ZodValidationPipe(expenseParamsSchema)) params: z.infer<typeof expenseParamsSchema>,
    @Body(new ZodValidationPipe(moveExpenseSchema)) body: z.infer<typeof moveExpenseSchema>,
    @Headers('host') host: string,
  ): Promise<{ companyId: string; expenseId: string }> {
    return this.expenses.move(user, params.companyId, params.expenseId, body, `http://${host}`);
  }
}
