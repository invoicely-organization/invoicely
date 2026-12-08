import type { ReactNode } from 'react';
import type { FindingSeverity } from '@invoicely/shared';
import { TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '../../components/alert';
import type { Finding } from '../../services/findings';
import { t } from '../../i18n/t';

// The tint of the block by the severity (the status block of the prototype, components/alert).
const ALERT_VARIANT = {
  blocking: 'destructive',
  critical: 'destructive',
  warning: 'warning',
  info: 'default',
} as const satisfies Readonly<Record<FindingSeverity, 'destructive' | 'warning' | 'default'>>;

interface FindingAlertProps {
  readonly finding: Finding;
  // What the user can do with it, "Наред е" (features/finding-dismiss).
  readonly action?: ReactNode;
}

// One finding on a record: the severity in words next to the text, never only the colour (ADR-001 §16), and its action
// under the text, as the block of a signal on D2-dokument--signal-nared-e.png.
export function FindingAlert({ finding, action }: FindingAlertProps) {
  return (
    <Alert variant={ALERT_VARIANT[finding.severity]}>
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>{t(`finding.severity.${finding.severity}`)}</AlertTitle>
      <AlertDescription className="gap-3">
        <p>{finding.message}</p>
        {action}
      </AlertDescription>
    </Alert>
  );
}
