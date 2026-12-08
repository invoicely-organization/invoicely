import { AppError } from '../../common/errors/index.js';

// The answer for a workspace the user is not a member of: the same for a foreign and for a missing one, so the answer
// does not tell whether it exists (ADR-002 §8: 403 "няма достъп").
export function noWorkspaceAccess(): AppError {
  return new AppError({ code: 'FORBIDDEN', status: 403, message: 'Нямаш достъп до тази кантора' });
}

// The answer for a company the user has no access to is `noCompanyAccess` of common/db, where the access is read.
export { noCompanyAccess } from '../../common/db/index.js';
