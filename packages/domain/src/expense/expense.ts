// What is flagged on an expense (GLOSSARY „Бележка“): the notes of its scan and what the code itself can check. An
// error stops the confirmation until it is fixed; a warning asks only for a check. Everything that can be worked out
// is worked out here, never asked of the scan.

export type ExpenseSeverity = 'error' | 'warning';

// The fields of an expense a note or a check points to.
export type ExpenseField = 'supplierName' | 'number' | 'issueDate' | 'net' | 'gross';

// A note of the scan: to a field (why it is empty or doubtful) or, with no field, to the whole expense. `options` are
// the values the scan hesitates between.
export interface ScanNote {
  readonly field: string | null;
  readonly severity: ExpenseSeverity;
  readonly text: string;
  readonly options?: readonly string[];
}

// One flagged thing of an expense.
export interface ExpenseProblem {
  readonly field: string | null;
  readonly severity: ExpenseSeverity;
  readonly text: string;
  readonly options?: readonly string[];
}

// What the checks read of an expense: the values as they are now, null for one that is missing, and the notes of its
// scan.
export interface ExpenseFacts {
  readonly supplierName: string | null;
  readonly number: string | null;
  readonly issueDate: string | null;
  // The base and the total, in cents of the currency of the document.
  readonly netCents: number | null;
  readonly grossCents: number | null;
  readonly scanNotes: readonly ScanNote[];
}

// The general note of an expense no scan has read, because the api has no key for the AI.
export const SCAN_OFF_NOTE: ScanNote = { field: null, severity: 'warning', text: 'Сканирането не е включено. Попълни разхода на ръка.' };

// The general note of an expense whose scan failed after its last attempt, or was refused by the model: the file is
// kept and the expense waits with empty fields.
export const SCAN_FAILED_NOTE: ScanNote = { field: null, severity: 'warning', text: 'Сканирането не успя. Сканирай наново или попълни на ръка.' };

/** The general note of a file longer than the scan reads: what was scanned is said, never passed over in silence. */
export function scanCutNote(pageCount: number, scannedPages: number): ScanNote {
  return { field: null, severity: 'warning', text: `Файлът има ${pageCount} страници. Сканирани са първите ${scannedPages}.` };
}

// The fields an expense is not confirmed without, with the text of the error of each.
const REQUIRED: readonly { readonly field: ExpenseField; readonly text: string; readonly missing: (expense: ExpenseFacts) => boolean }[] = [
  { field: 'supplierName', text: 'Липсва доставчикът', missing: (e) => isBlank(e.supplierName) },
  { field: 'number', text: 'Липсва номерът на документа', missing: (e) => isBlank(e.number) },
  { field: 'issueDate', text: 'Липсва датата на издаване', missing: (e) => isBlank(e.issueDate) },
  { field: 'net', text: 'Липсва основата', missing: (e) => e.netCents === null },
  { field: 'gross', text: 'Липсва общата сума', missing: (e) => e.grossCents === null },
];

function isBlank(value: string | null): boolean {
  return value === null || value.trim() === '';
}

/** Everything flagged on an expense: the errors first, then the warnings, each group in the order of the form. */
export function expenseProblems(expense: ExpenseFacts): ExpenseProblem[] {
  const checks: ExpenseProblem[] = REQUIRED.filter((r) => r.missing(expense)).map((r) => ({ field: r.field, severity: 'error', text: r.text }));
  const all = [...checks, ...expense.scanNotes];
  return [...all.filter((p) => p.severity === 'error'), ...all.filter((p) => p.severity === 'warning')];
}

/** How many errors and how many warnings: what a block of „За проверка“ shows. */
export function problemCounts(problems: readonly ExpenseProblem[]): { readonly errors: number; readonly warnings: number } {
  const errors = problems.filter((p) => p.severity === 'error').length;
  return { errors, warnings: problems.length - errors };
}
