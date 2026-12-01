import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type Member, teamKeys } from '../../entities/team';
import { ApiError, apiFetch } from '../../shared/api';
import { ConfirmDialog } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { toast } from '../../shared/ui/sonner';
import { memberRemoveTexts } from './texts';

interface MemberRemoveButtonProps {
  readonly workspaceId: string;
  readonly member: Member;
}

// "Премахни" next to a member (К12): the question, then DELETE .../members/{userId}. The member loses the access to
// every company from his next request; the server checks who may be removed (К13). The invitations he made are
// cancelled with him, so the list of the pending ones is read again too.
export function MemberRemoveButton({ workspaceId, member }: MemberRemoveButtonProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  async function remove(): Promise<void> {
    try {
      await apiFetch<unknown>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(member.userId)}`,
        { method: 'DELETE' },
      );
    } catch (e) {
      // The dialog stays open (ConfirmDialog); the reason is a notification (ADR-001 §11).
      toast.error(e instanceof ApiError ? e.message : memberRemoveTexts.notRemoved);
      throw e;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: teamKeys.members(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: teamKeys.invitations(workspaceId) }),
    ]);
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
      >
        {memberRemoveTexts.remove}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={memberRemoveTexts.question(member.fullName)}
        actionLabel={memberRemoveTexts.remove}
        onConfirm={remove}
      />
    </>
  );
}
