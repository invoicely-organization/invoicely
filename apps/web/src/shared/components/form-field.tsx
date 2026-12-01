import { cloneElement, isValidElement, type ReactElement } from 'react';
import { Label } from '../ui/label';
import { FieldMessage } from './field-message';

/** The id of the field with this name in the form ("lines.0.quantity" is "field-lines-0-quantity"). */
export function fieldId(name: string): string {
  return `field-${name.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

interface FieldChildProps {
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

export interface FormFieldProps {
  /** The name of the field in the form, the same as the `path` of an error from the API (ADR-001 §11). */
  readonly name: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
  /** The field: it gets `id`, `aria-invalid` and `aria-describedby`. */
  readonly children: ReactElement<FieldChildProps>;
}

// The label, the field, the hint and the error; the error is tied to the field with aria-describedby (ADR-001 §16).
export function FormField({ name, label, hint, error, children }: FormFieldProps) {
  const id = fieldId(name);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const own = isValidElement(children) ? children.props['aria-describedby'] : undefined;
  const describedBy = [own, hint === undefined ? undefined : hintId, error === undefined ? undefined : errorId]
    .filter(Boolean)
    .join(' ');
  const field = cloneElement(children, {
    id,
    'aria-invalid': error === undefined ? undefined : true,
    'aria-describedby': describedBy === '' ? undefined : describedBy,
  });
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {field}
      {hint !== undefined && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error !== undefined && <FieldMessage id={errorId}>{error}</FieldMessage>}
    </div>
  );
}
