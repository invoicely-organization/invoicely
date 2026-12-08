import { Link } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { isStartNumberSet } from '../../services/sequences';
import type { NumberSequence } from '../../services/sequences';
import { Alert, AlertDescription } from '../../components/alert';
import { t } from '../../i18n/t';

interface StartNumberNoticeProps {
  readonly companyId: string;
  readonly sequence: NumberSequence;
}

// The band of the forms of an invoice, a protocol and a sales report (INV-161): while the sequence of the form has no
// start number, it asks for it and leads to the screen "Номерация"; once it is set, nothing (ADR-009 §4).
export function StartNumberNotice({ companyId, sequence }: StartNumberNoticeProps) {
  if (isStartNumberSet(sequence)) return null;
  return (
    <Alert variant="warning">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p>{t('sequenceStart.notice')}</p>
        <Link
          to="/c/$companyId/numbering"
          params={{ companyId }}
          className="font-medium text-primary underline underline-offset-4 hover:no-underline"
        >
          {t('sequenceStart.noticeLink')}
        </Link>
      </AlertDescription>
    </Alert>
  );
}
