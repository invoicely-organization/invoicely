// shared/components: the components built on shared/ui that every screen uses (ADR-001 "2. Слоеве"): PageState; the
// common parts of the forms (INV-111): MoneyInput, DecimalInput, DateInput, FormField, FormErrorSummary,
// applyApiErrors, ConfirmDialog, ReasonDialog (INV-84), DialogActions and useRunOnce (the foot of a dialog with an
// action and one run of it at a time), VersionConflictDialog and Combobox; the choice of a currency (INV-92:
// CurrencySelect); the file organisms (INV-105): FileViewer (shows one file; pdf.js is loaded only when it shows a PDF)
// and FileDropzone (takes files and says which are accepted; it uploads nothing); the points of the menu of a company
// (company-nav-items.ts: INV-109 builds the menu from them, INV-210 reads "Документи"); the menu itself and the parts of
// the lists (INV-109).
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
// INV-90 К6: a form with changes not saved asks before its page is left (ADR-001 §3).
export { UnsavedChangesGuard } from './unsaved-changes-guard';
// The foot of a dialog with an action; a form in a dialog uses it for its submit button (INV-92), and one run of the
// action at a time (INV-87).
export { DialogActions, useRunOnce } from './dialog-actions';
export type { ConfirmDialogProps } from './confirm-dialog';
export { ReasonDialog } from './reason-dialog';
export type { ReasonDialogProps } from './reason-dialog';
export { VersionConflictDialog } from './version-conflict-dialog';
export type { VersionConflictDialogProps } from './version-conflict-dialog';
export { versionConflictOf } from './version-conflict';
export type { VersionConflict } from './version-conflict';
export { Combobox } from './combobox';
export { CurrencySelect } from './currency-select';
export type { CurrencySelectProps } from './currency-select';
export type { ComboboxOption, ComboboxProps } from './combobox';
export { FileViewer } from './file-viewer';
export type { FileViewerProps } from './file-viewer';
export type { FileViewerFile } from './file-viewer-source';
export type { FileZoomLimits } from './file-viewer-zoom';
export { FileDropzone } from './file-dropzone';
export type { FileDropzoneProps } from './file-dropzone';
export type { FileDropzoneResult } from './file-dropzone-check';
export { companyHomePath, companyNavHref, companyNavItems } from './company-nav-items';
export type { CompanyNavItem, CompanyNavPlace } from './company-nav-items';
// INV-109: the menu of a company (the bar and the panels „Още“ and „Меню“), and the parts of the lists: DataTable (on
// TanStack Table and Virtual), MoneyCell (a sum through shared/format) and StatusBadge (a status with its text and tone).
export { CompanyNav } from './company-nav';
export { DataTable } from './data-table';
export type { DataTableColumn, DataTableEmpty, DataTableError, DataTableProps, DataTableSearch } from './data-table';
export { MoneyCell } from './money-cell';
export { StatusBadge } from './status-badge';
export type { StatusTone } from './status-badge';
export { monthTitle, weekdayName, weekdayShort } from './calendar-names';
