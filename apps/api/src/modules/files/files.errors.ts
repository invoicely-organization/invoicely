import { AppError } from '../../common/errors/index.js';

// 404 for a file the company does not have, and for a local address that is not signed or has ended.
export function fileNotFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: 'Файлът не е намерен' });
}
