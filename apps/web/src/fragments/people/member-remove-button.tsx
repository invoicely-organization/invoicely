import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Member } from '../../services/people';
import { peopleKeys } from '../../services/people';
import { ApiError } from '../../helpers/api-error';
import { removeMember } from '../../services/generated';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { Button } from '../../components/button';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';

interface MemberRemoveButtonProps {
  readonly workspaceId: string;
  readonly member: Member;
}

// "Премахни" next to a member: the question, then DELETE .../members/{userId}. The member loses the access to
// every company from his next request; the server checks who may be removed. The invitations he made are
// cancelled with him, so the list of the pending ones is read again too.
export function MemberRemoveButton({ workspaceId, member }: MemberRemoveButtonProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  async function remove(): Promise<void> {
    try {
      await removeMember(workspaceId, member.userId);
    } catch (e) {
      // The dialog stays open (ConfirmDialog); the reason is a notification.
      toast.error(e instanceof ApiError ? e.message : t('memberRemove.notRemoved'));
      throw e;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: peopleKeys.members(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: peopleKeys.invitations(workspaceId) }),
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
