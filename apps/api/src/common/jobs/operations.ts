// The long operations of common/jobs (ADR-002 §8 "Дълги операции"; ADR-003 §19 `operations`): what an operation is
// when its job fails, and the error it then shows. The SQL is in operations.repository.ts.

// pg-boss counts the retries after the first attempt (`retryCount` 0 on the first one; retryLimit = attempts − 1,
// queues.ts), so the attempt with retryCount = retryLimit is the last one (INV-86 К13: "падне и на последния опит").
export function isLastAttempt(retryCount: number, retryLimit: number): boolean {
  return retryCount >= retryLimit;
}

export interface OperationError {
  readonly code: string;
  readonly message: string;
}

// The error a failed operation shows (ADR-001 §11: "кодът, съобщението и „Опитай пак“").
const FAILED: OperationError = { code: 'JOB_FAILED', message: 'Операцията не мина' };

export function operationError(): OperationError {
  return FAILED;
}
