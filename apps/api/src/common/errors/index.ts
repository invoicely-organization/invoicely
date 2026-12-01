// common/errors: AppError, the error the api answers with on purpose, and ApiExceptionFilter, the one filter that turns
// every error into the error format of the contract (ADR-002 §3, §8, §11).
export { AppError } from './app-error.js';
export { ApiExceptionFilter } from './api-exception.filter.js';
