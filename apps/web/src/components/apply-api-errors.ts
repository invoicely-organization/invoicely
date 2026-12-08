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

// The path is a field of this form when a field with this name is registered in the form, with or without a value (a
// new line added without "lines.1.quantity"), or when the values of the form have it ("lines.0.quantity").
function isFieldOf<T extends FieldValues, TOut>(form: UseFormReturn<T, unknown, TOut>, path: string): path is Path<T> {
  if (path === '') return false;
  if (form.control._names.mount.has(path)) return true;
  let node: unknown = form.getValues();
  for (const key of path.split('.')) {
    if (!isRecord(node) || !(key in node)) return false;
    node = node[key];
  }
  return true;
}

/**
 * Puts the field errors of the API under their fields and focuses the first wrong field. An error without a field (an
 * empty `path`, or a path that is neither a registered field nor a value of the form) goes to the top of the form, in
 * FormErrorSummary.
 */
// `TOut` is what the form's schema makes of the values (the same values, unless the schema transforms them).
export function applyApiErrors<T extends FieldValues, TOut = T>(form: UseFormReturn<T, unknown, TOut>, fields: readonly ApiFieldError[]): void {
  form.clearErrors();
  let focused = false;
  fields.forEach((error, index) => {
    const type = error.code ?? 'api';
    if (isFieldOf(form, error.path)) {
      form.setError(error.path, { type, message: error.message }, { shouldFocus: !focused });
      focused = true;
    } else {
      form.setError(`root.${FORM_ERROR_PREFIX}${String(index)}`, { type, message: error.message });
    }
  });
}
