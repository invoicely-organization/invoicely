import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type Finding, type FindingsList, findingKeys } from '../../entities/finding';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { ReasonDialog } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { toast } from '../../shared/ui/sonner';
import { findingDismissTexts } from './texts';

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
      await apiFetch<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/findings/${encodeURIComponent(finding.id)}/dismiss`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': intent.key },
          body: JSON.stringify({ reason: trimmed, version: finding.version }),
        },
      );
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
    toast.success(findingDismissTexts.dismissed);
  }

  return (
    <ReasonDialog
      trigger={
        <Button type="button" variant="outline">
          {findingDismissTexts.ok}
        </Button>
      }
      title={findingDismissTexts.why}
      description={finding.message}
      actionLabel={findingDismissTexts.ok}
      maxLength={REASON_MAX}
      reason={reason}
      onReasonChange={setReason}
      onConfirm={dismiss}
    />
  );
}
