import { useMembers, usePendingInvitations } from '../../entities/team';
import { InvitationCancelButton } from '../../features/invitation-cancel';
import { MemberRemoveButton } from '../../features/member-remove';
import { TeamInviteForm } from '../../features/team-invite';
import { PageState } from '../../shared/components';
import { formatDateSofia } from '../../shared/date';
import { Badge } from '../../shared/ui/badge';
import { workspaceScreenTexts } from './texts';

interface TeamPanelProps {
  readonly workspaceId: string;
}

// "Кантора" → "Екип" (INV-85): "Покани", the members with name and email ("създал кантората" next to the creator,
// "Премахни" where the api allows it), and under them the pending invitations with "Отмени".
export function TeamPanel({ workspaceId }: TeamPanelProps) {
  const members = useMembers(workspaceId);
  const invitations = usePendingInvitations(workspaceId);

  if (members.isError || invitations.isError) {
    return (
      <PageState
        kind="error"
        title={workspaceScreenTexts.teamLoadError}
        onRetry={() => {
          void members.refetch();
          void invitations.refetch();
        }}
      />
    );
  }
  if (members.data === undefined || invitations.data === undefined) return <PageState kind="loading" />;

  return (
    <div className="flex flex-col gap-8">
      <TeamInviteForm workspaceId={workspaceId} />
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{workspaceScreenTexts.members}</h2>
        <ul className="flex flex-col divide-y rounded-lg border">
          {members.data.items.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{m.fullName}</span>
                <span className="truncate text-sm text-muted-foreground">{m.email}</span>
              </div>
              {m.isCreator && <Badge variant="secondary">{workspaceScreenTexts.creator}</Badge>}
              {m.canRemove && <MemberRemoveButton workspaceId={workspaceId} member={m} />}
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{workspaceScreenTexts.pending}</h2>
        {invitations.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{workspaceScreenTexts.noPending}</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {invitations.data.items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{i.email}</span>
                  <span className="text-sm text-muted-foreground">
                    {workspaceScreenTexts.validUntil(formatDateSofia(i.expiresAt))}
                  </span>
                </div>
                <InvitationCancelButton workspaceId={workspaceId} invitation={i} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
