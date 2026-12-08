import { ApiError } from '../helpers/api-error';

/** What a 409 VERSION_CONFLICT carries in details.current (ADR-002 §8): the record as it is now, who changed it and when. */
export interface VersionConflict {
  readonly current: Readonly<Record<string, unknown>>;
  readonly version: number;
  readonly updatedAt: string;
  readonly updatedBy: { readonly id: string; readonly fullName: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The conflict of a failed save, or null when the error is another one or carries no current version. */
export function versionConflictOf(error: unknown): VersionConflict | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const current = error.details['current'];
  if (!isRecord(current)) return null;
  const { version, updatedAt, updatedBy } = current;
  if (typeof version !== 'number' || typeof updatedAt !== 'string' || !isRecord(updatedBy)) return null;
  const { id, fullName } = updatedBy;
  if (typeof id !== 'string' || typeof fullName !== 'string') return null;
  return { current, version, updatedAt, updatedBy: { id, fullName } };
}
