import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PendingInvitation } from '../../services/team';
import { teamKeys } from '../../services/team';
import { ApiError } from '../../helpers/api-error';
import { cancelInvitation } from '../../services/generated';
import { Button } from '../../components/button';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

interface InvitationCancelButtonProps {
  readonly workspaceId: string;
  readonly invitation: PendingInvitation;
}

// "Отмени" next to a pending invitation (INV-85 "Какво правим"): its link then shows "Поканата е отменена" (К7). A
// second click before the answer sends nothing; a failure is a notification, and the list shows what is true now.
export function InvitationCancelButton({ workspaceId, invitation }: InvitationCancelButtonProps) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  async function cancel(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await cancelInvitation(workspaceId, invitation.id);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('invitationCancel.notCancelled'));
    } finally {
      await queryClient.invalidateQueries({ queryKey: teamKeys.invitations(workspaceId) });
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-disabled={pending}
      onClick={() => void cancel()}
    >
      {t('invitationCancel.cancel')}
    </Button>
  );
}
