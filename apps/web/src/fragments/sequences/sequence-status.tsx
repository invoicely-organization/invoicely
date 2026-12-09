import { forwardRef } from 'react';
import { formatDate, formatDateSofia } from '../../helpers/date';
import type { NumberSequence } from '../../services/sequences';
import { t } from '../../i18n/t';

interface SequenceStatusProps {
  readonly sequence: NumberSequence;
}

// A sequence with its start number set (INV-161, the table of the states): the last issued number while there is one,
// with the day it was issued (INV-226 К18), the next number and the day the start number was set (in Bulgaria, ADR-001 §7). It takes the focus after the number
// is set, so the focus is not lost when the field and its button go away (ADR-001 §16).
export const SequenceStatus = forwardRef<HTMLDivElement, SequenceStatusProps>(function SequenceStatus({ sequence }, ref) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      className="flex flex-col gap-1 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {sequence.lastNumber !== null && (
        <p className="tabular-nums">
          {sequence.lastIssueDate === null
            ? t('sequence.lastNumber', { n: sequence.lastNumber })
            : t('sequence.lastIssued', { n: sequence.lastNumber, date: formatDate(sequence.lastIssueDate) })}
        </p>
      )}
      {sequence.nextNumber !== null && (
        <p className="font-medium tabular-nums">{t('sequence.nextNumber', { n: sequence.nextNumber })}</p>
      )}
      {sequence.startNumberSetAt !== null && (
        <p className="text-muted-foreground">{t('sequence.setOn', { date: formatDateSofia(sequence.startNumberSetAt) })}</p>
      )}
    </div>
  );
});
