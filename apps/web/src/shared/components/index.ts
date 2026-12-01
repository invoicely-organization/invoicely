// shared/components: the components built on shared/ui that every screen uses (ADR-001 "2. Слоеве"): PageState; the
// common parts of the forms (INV-111): MoneyInput, DecimalInput, DateInput, FormField, FormErrorSummary,
// applyApiErrors, ConfirmDialog and Combobox.
export { PageState } from './page-state';
export type { PageStateProps } from './page-state';
export { MoneyInput } from './money-input';
export type { MoneyInputProps } from './money-input';
export { DecimalInput } from './decimal-input';
export type { DecimalInputProps } from './decimal-input';
export { DateInput } from './date-input';
export type { DateInputProps } from './date-input';
export { FormField, fieldId } from './form-field';
export type { FormFieldProps } from './form-field';
export { FormErrorSummary } from './form-error-summary';
export { applyApiErrors } from './apply-api-errors';
export type { ApiFieldError } from './apply-api-errors';
export { ConfirmDialog } from './confirm-dialog';
export type { ConfirmDialogProps } from './confirm-dialog';
export { Combobox } from './combobox';
export type { ComboboxOption, ComboboxProps } from './combobox';
