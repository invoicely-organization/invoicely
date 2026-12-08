import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Member } from '../../services/team';
import { teamKeys } from '../../services/team';
import { ApiError } from '../../helpers/api-error';
import { removeMember } from '../../services/generated';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { Button } from '../../components/button';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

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
      await removeMember(workspaceId, member.userId);
    } catch (e) {
      // The dialog stays open (ConfirmDialog); the reason is a notification (ADR-001 §11).
      toast.error(e instanceof ApiError ? e.message : t('memberRemove.notRemoved'));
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
        {t('memberRemove.remove')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('memberRemove.question', { name: member.fullName })}
        actionLabel={t('memberRemove.remove')}
        onConfirm={remove}
      />
    </>
  );
}
