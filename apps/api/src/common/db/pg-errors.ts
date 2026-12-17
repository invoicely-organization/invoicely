// The errors of Postgres a service turns into an answer of the contract.

// A unique violation of Postgres on the constraint `name` (SQLSTATE 23505): two requests at the same time met the
// constraint that keeps the rule.
export function isUniqueViolation(error: unknown, name: string): boolean {
  if (error === null || typeof error !== 'object') return false;
  return Reflect.get(error, 'code') === '23505' && Reflect.get(error, 'constraint') === name;
}

// A violation of a foreign key (SQLSTATE 23503): a row that is still pointed to is not deleted.
export function isForeignKeyViolation(error: unknown): boolean {
  return error !== null && typeof error === 'object' && Reflect.get(error, 'code') === '23503';
}
