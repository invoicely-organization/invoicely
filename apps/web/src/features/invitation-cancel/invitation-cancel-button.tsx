import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type PendingInvitation, teamKeys } from '../../entities/team';
import { ApiError, apiFetch } from '../../shared/api';
import { Button } from '../../shared/ui/button';
import { toast } from '../../shared/ui/sonner';
import { invitationCancelTexts } from './texts';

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
      await apiFetch<unknown>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitation.id)}`,
        { method: 'DELETE' },
      );
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : invitationCancelTexts.notCancelled);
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
      {invitationCancelTexts.cancel}
    </Button>
  );
}
