import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import {
  type ErrorCode,
  INTERNAL_ERROR_MESSAGE,
  UNAUTHENTICATED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
} from '@invoicely/shared';
import { AppError } from './app-error.js';

interface ErrorBody {
  readonly error: { readonly code: string; readonly message: string; readonly details?: Readonly<Record<string, unknown>> };
}

interface HttpReply {
  status(code: number): { json(body: ErrorBody): unknown };
}

interface HttpError {
  readonly code: ErrorCode;
  readonly message: string;
}

// The code and message of an HttpException of Nest that does not carry the error format (a route that does not exist,
// a body that is not JSON, Nest's own 401). The messages of an unknown error (INTERNAL_ERROR_MESSAGE), of
// VALIDATION_FAILED and of UNAUTHENTICATED come from the contract (@invoicely/shared).
const HTTP_ERRORS: Readonly<Partial<Record<number, HttpError>>> = {
  [HttpStatus.BAD_REQUEST]: { code: 'VALIDATION_FAILED', message: VALIDATION_FAILED_MESSAGE },
  [HttpStatus.UNAUTHORIZED]: { code: 'UNAUTHENTICATED', message: UNAUTHENTICATED_MESSAGE },
  [HttpStatus.FORBIDDEN]: { code: 'FORBIDDEN', message: 'Нямаш достъп до тази фирма' },
  [HttpStatus.NOT_FOUND]: { code: 'NOT_FOUND', message: 'Няма такъв запис' },
  [HttpStatus.METHOD_NOT_ALLOWED]: { code: 'REQUEST_REJECTED', message: 'Това действие не е позволено за този адрес' },
  [HttpStatus.PAYLOAD_TOO_LARGE]: { code: 'REQUEST_REJECTED', message: 'Заявката е твърде голяма' },
  [HttpStatus.TOO_MANY_REQUESTS]: { code: 'REQUEST_REJECTED', message: 'Твърде много заявки. Опитай пак след малко.' },
};

// Any other 4xx keeps its status with this code and message: a 4xx is no error of the server (ADR-002 §8, INV-188 К1).
const OTHER_4XX: HttpError = { code: 'REQUEST_REJECTED', message: 'Заявката не може да бъде изпълнена' };

function httpError(status: number): HttpError | null {
  const known = HTTP_ERRORS[status];
  if (known !== undefined) return known;
  return status >= 400 && status < 500 ? OTHER_4XX : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// A body that already has the error format ({ error: { code, message } }), as the M1 guards throw it.
function contractBody(value: unknown): ErrorBody | null {
  if (!isRecord(value) || !isRecord(value['error'])) return null;
  const { code, message, details } = value['error'];
  if (typeof code !== 'string' || typeof message !== 'string') return null;
  return { error: { code, message, ...(isRecord(details) ? { details } : {}) } };
}

function bodyOf(exception: unknown): { status: number; body: ErrorBody } | null {
  if (exception instanceof AppError) {
    const { code, message, details } = exception;
    return { status: exception.status, body: { error: { code, message, ...(details ? { details } : {}) } } };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const own = contractBody(exception.getResponse());
    if (own !== null) return { status, body: own };
    const known = httpError(status);
    if (known !== null) return { status, body: { error: { code: known.code, message: known.message } } };
  }
  return null;
}

// The one exception filter of the api (ADR-002 §3, §8): every error leaves in the format of the contract,
// { "error": { "code", "message", "details"? } }. An unknown error is 500 INTERNAL_ERROR without details; it goes only
// into the log.
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<HttpReply>();
    const known = bodyOf(exception);
    if (known !== null) {
      reply.status(known.status).json(known.body);
      return;
    }
    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    reply
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ error: { code: 'INTERNAL_ERROR', message: INTERNAL_ERROR_MESSAGE } });
  }
}
