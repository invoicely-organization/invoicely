import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Finding, FindingsList } from '../../services/findings';
import { findingKeys } from '../../services/findings';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { dismissFinding } from '../../services/generated';
import { ReasonDialog } from '../../components/reason-dialog';
import { Button } from '../../components/button';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

// The api refuses a reason over 500 characters the same way (modules/checks, ChecksController).
const REASON_MAX = 500;

interface FindingDismissButtonProps {
  readonly companyId: string;
  readonly finding: Finding;
}

// "Наред е" on a finding (INV-84 К5, К12; ADR-010 "Отхвърлянето иска причина"): the dialog "Защо е наред?" asks the
// reason. POST .../findings/{id}/dismiss carries the version the user saw (ADR-002 §8) and one Idempotency-Key per
// intent (ADR-001 §11); the dialog sends nothing while the first press is on its way, so a double click dismisses once.
// A finding the check changed meanwhile is a 409: its message stays in the dialog and the list is read again, so the
// next "Наред е" sends the new version.
export function FindingDismissButton({ companyId, finding }: FindingDismissButtonProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  // One key per intent: the finding, its version and the reason as it is sent (ADR-001 §11).
  const intent = useIntent({ findingId: finding.id, version: finding.version, reason: reason.trim() });

  async function dismiss(trimmed: string): Promise<void> {
    try {
      await dismissFinding(companyId, finding.id, { reason: trimmed, version: finding.version }, { 'Idempotency-Key': intent.key });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: findingKeys.open(companyId) });
      }
      throw error;
    }
    intent.complete();
    queryClient.setQueryData<FindingsList>(findingKeys.open(companyId), (list) =>
      list === undefined ? list : { ...list, items: list.items.filter((f) => f.id !== finding.id) },
    );
    void queryClient.invalidateQueries({ queryKey: findingKeys.open(companyId) });
    toast.success(t('findingDismiss.dismissed'));
  }

  return (
    <ReasonDialog
      trigger={
        <Button type="button" variant="outline">
          {t('findingDismiss.ok')}
        </Button>
      }
      title={t('findingDismiss.why')}
      description={finding.message}
      actionLabel={t('findingDismiss.ok')}
      maxLength={REASON_MAX}
      reason={reason}
      onReasonChange={setReason}
      onConfirm={dismiss}
    />
  );
}
