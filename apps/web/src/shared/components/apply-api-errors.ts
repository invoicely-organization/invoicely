import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';

/** One error of `details.fields` of the API (ADR-001 §11): `path` is the name of the field in the form. */
export interface ApiFieldError {
  readonly path: string;
  readonly message: string;
  readonly code?: string | undefined;
}

/** The key under `errors.root` of an error without a field; FormErrorSummary shows these at the top of the form. */
export const FORM_ERROR_PREFIX = 'api';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// The path is a field of this form when the values of the form have it ("lines.0.quantity").
function isFieldOf<T extends FieldValues>(values: T, path: string): path is Path<T> {
  if (path === '') return false;
  let node: unknown = values;
  for (const key of path.split('.')) {
    if (!isRecord(node) || !(key in node)) return false;
    node = node[key];
  }
  return true;
}

/**
 * Puts the field errors of the API under their fields and focuses the first wrong field. An error without a field (an
 * empty `path`, or a path the form does not have) goes to the top of the form, in FormErrorSummary.
 */
export function applyApiErrors<T extends FieldValues>(form: UseFormReturn<T>, fields: readonly ApiFieldError[]): void {
  form.clearErrors();
  const values = form.getValues();
  let focused = false;
  fields.forEach((error, index) => {
    const type = error.code ?? 'api';
    if (isFieldOf(values, error.path)) {
      form.setError(error.path, { type, message: error.message }, { shouldFocus: !focused });
      focused = true;
    } else {
      form.setError(`root.${FORM_ERROR_PREFIX}${String(index)}`, { type, message: error.message });
    }
  });
}
