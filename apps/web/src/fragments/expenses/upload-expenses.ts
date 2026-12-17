import { EXPENSE_FILE_MAX_BYTES, EXPENSE_FILE_TYPES, EXPENSE_FILES_MAX } from '@invoicely/shared';
import { checkFiles } from '../../components/file-dropzone-check';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import type { UploadedExpense } from '../../services/expenses';

// What became of each file of one drop or choice: a new expense, the expense the company already has of the same file,
// or a refusal with its reason (by the check here, or by the api, whose text is shown as it is).
export type UploadOutcome =
  | { readonly file: File; readonly kind: 'uploaded'; readonly expenseId: string }
  | { readonly file: File; readonly kind: 'known'; readonly expenseId: string }
  | { readonly file: File; readonly kind: 'refused'; readonly reason: string };

// At most this many files travel at once: 50 files of 20 MB do not all start together.
const AT_ONCE = 3;

/**
 * Uploads the files of one drop, each in a request of its own with an Idempotency-Key of its own, so a file that is
 * refused does not stop the others. One outcome per file, in the order of the files; `onOutcome` hears each as it
 * comes. More files than the limit: none is uploaded.
 */
export async function uploadExpenses(
  files: readonly File[],
  upload: (file: File, key: string) => Promise<UploadedExpense>,
  onOutcome: (outcome: UploadOutcome) => void = () => undefined,
): Promise<UploadOutcome[]> {
  const checked = checkFiles(files, { accept: EXPENSE_FILE_TYPES, maxSizeBytes: EXPENSE_FILE_MAX_BYTES, maxFiles: EXPENSE_FILES_MAX });
  const outcomes: UploadOutcome[] = [];
  let next = 0;
  const one = async (at: number): Promise<UploadOutcome> => {
    const result = checked[at];
    if (result === undefined) throw new Error('No such file');
    if (!result.accepted) return { file: result.file, kind: 'refused', reason: result.reason };
    try {
      const answer = await upload(result.file, crypto.randomUUID());
      return { file: result.file, kind: answer.alreadyUploaded ? 'known' : 'uploaded', expenseId: answer.expenseId };
    } catch (error) {
      return { file: result.file, kind: 'refused', reason: error instanceof ApiError ? error.message : t('expenses.uploadFailed') };
    }
  };
  const worker = async (): Promise<void> => {
    while (next < checked.length) {
      const at = next;
      next += 1;
      const outcome = await one(at);
      outcomes[at] = outcome;
      onOutcome(outcome);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, checked.length) }, worker));
  return outcomes;
}
