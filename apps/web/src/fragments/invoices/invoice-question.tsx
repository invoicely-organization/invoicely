import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { Button } from '../../components/button';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';

/** The question of „Издай“: the number, the counterparty, the sum and the numbers a jump leaves out. */
export interface IssueQuestion {
  readonly number: string;
  readonly name: string;
  readonly grossCents: number;
  readonly skipped: { readonly from: string; readonly to: string } | null;
}

interface InvoiceQuestionProps {
  readonly question: IssueQuestion;
  readonly pending: boolean;
  /** „Откажи“ or Esc: the buttons come back. */
  readonly onCancel: () => void;
  readonly onIssue: () => void;
}

// The question before an invoice is issued (INV-226 К17, К16; the approved sketches 3в, 3д): it takes the place of the
// buttons at the end of the form, which stays in view; no window. „Издай“ takes the focus and is described by the
// question, so a screen reader says it and Enter answers it.
export function InvoiceQuestion({ question, pending, onCancel, onIssue }: InvoiceQuestionProps) {
  const questionId = useId();
  const noteId = useId();
  const issueButton = useRef<HTMLButtonElement>(null);
  const { skipped } = question;

  useEffect(() => {
    issueButton.current?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onCancel();
  }

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      onKeyDown={onKeyDown}
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-muted p-card"
    >
      <div className="flex flex-col gap-1">
        <p id={questionId} className="font-semibold">
          {t('invoices.question', { number: question.number, name: question.name, sum: formatMoney(question.grossCents, INVOICE_CURRENCY) })}
        </p>
        <p id={noteId} className="text-sm text-muted-foreground">
          {skipped !== null && (
            <span className="font-medium text-warning">
              {skipped.from === skipped.to
                ? t('invoices.questionSkippedOne', { n: skipped.from })
                : t('invoices.questionSkipped', { from: skipped.from, to: skipped.to })}{' '}
            </span>
          )}
          {t('invoices.questionNote')}
        </p>
      </div>
      <div className="flex gap-3">
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {t('form.confirmCancel')}
        </Button>
        <Button ref={issueButton} type="button" disabled={pending} aria-busy={pending} aria-describedby={`${questionId} ${noteId}`} onClick={onIssue}>
          {t('invoices.issue')}
        </Button>
      </div>
    </div>
  );
}
