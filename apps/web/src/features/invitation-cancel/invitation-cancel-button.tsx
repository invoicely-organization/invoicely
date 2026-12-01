import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type PendingInvitation, teamKeys } from '../../entities/team';
import { apiFetch } from '../../shared/api';
import { Button } from '../../shared/ui/button';
import { invitationCancelTexts } from './texts';

interface InvitationCancelButtonProps {
  readonly workspaceId: string;
  readonly invitation: PendingInvitation;
}

// "Отмени" next to a pending invitation (INV-85 "Какво правим"): its link then shows "Поканата е отменена" (К7).
export function InvitationCancelButton({ workspaceId, invitation }: InvitationCancelButtonProps) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function cancel(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await apiFetch<unknown>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitation.id)}`,
        { method: 'DELETE' },
      );
      await queryClient.invalidateQueries({ queryKey: teamKeys.invitations(workspaceId) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => void cancel()}>
        {invitationCancelTexts.cancel}
      </Button>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
