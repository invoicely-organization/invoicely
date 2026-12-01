import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type Member, teamKeys } from '../../entities/team';
import { apiFetch } from '../../shared/api';
import { ConfirmDialog } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { memberRemoveTexts } from './texts';

interface MemberRemoveButtonProps {
  readonly workspaceId: string;
  readonly member: Member;
}

// "Премахни" next to a member (К12): the question, then DELETE .../members/{userId}. The member loses the access to
// every company from his next request; the server checks who may be removed (К13).
export function MemberRemoveButton({ workspaceId, member }: MemberRemoveButtonProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(): Promise<void> {
    setError(null);
    try {
      await apiFetch<unknown>(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(member.userId)}`,
        { method: 'DELETE' },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    }
    await queryClient.invalidateQueries({ queryKey: teamKeys.members(workspaceId) });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {memberRemoveTexts.remove}
      </Button>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={memberRemoveTexts.question(member.fullName)}
        actionLabel={memberRemoveTexts.remove}
        showCloseButton={false}
        onConfirm={remove}
      />
    </>
  );
}
