import { Link } from '@tanstack/react-router';
import { useMembers, usePendingInvitations } from '../../services/team';
import { currentWorkspace, useMe } from '../../services/workspaces';
import { InvitationCancelButton } from '../../fragments/team/invitation-cancel-button';
import { MemberRemoveButton } from '../../fragments/team/member-remove-button';
import { TeamInviteForm } from '../../fragments/team/team-invite-form';
import { PageState } from '../../components/page-state';
import { formatDateSofia } from '../../helpers/date';
import { Badge } from '../../components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/card';
import { PageHeader } from '../../components/page-header';
import { Section } from '../../components/section';
import { t } from '../../i18n/t';

// A list of the team: white rows on the grey canvas, as the list of the dashboard.
const LIST = 'flex flex-col divide-y overflow-hidden rounded-3xl bg-card';
const ROW = 'flex flex-wrap items-center gap-3 px-card py-4';

// The members with name and email ("създал кантората" next to the creator, "Премахни" where the api allows it), and
// under them the pending invitations with "Отмени".
function Team({ workspaceId }: { readonly workspaceId: string }) {
  const members = useMembers(workspaceId);
  const invitations = usePendingInvitations(workspaceId);

  // The error is for a first load: a refresh in the background that fails keeps the team shown (ADR-001 §13).
  if ((members.isError && members.data === undefined) || (invitations.isError && invitations.data === undefined)) {
    return (
      <PageState
        kind="error"
        title={t('teamScreen.loadError')}
        onRetry={() => {
          void members.refetch();
          void invitations.refetch();
        }}
      />
    );
  }
  if (members.data === undefined || invitations.data === undefined) return <PageState kind="loading" />;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t('teamScreen.invite')}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <TeamInviteForm workspaceId={workspaceId} />
        </CardContent>
      </Card>
      <Section title={t('teamScreen.members')} state={{ kind: 'data' }}>
        <ul className={LIST}>
          {members.data.items.map((m) => (
            <li key={m.userId} className={ROW}>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">{m.fullName}</span>
                <span className="truncate text-sm text-muted-foreground">{m.email}</span>
              </div>
              {m.isCreator && <Badge variant="secondary">{t('teamScreen.creator')}</Badge>}
              {m.canRemove && <MemberRemoveButton workspaceId={workspaceId} member={m} />}
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title={t('teamScreen.pending')}
        state={invitations.data.items.length === 0 ? { kind: 'empty', text: t('teamScreen.noPending') } : { kind: 'data' }}
      >
        <ul className={LIST}>
          {invitations.data.items.map((i) => (
            <li key={i.id} className={ROW}>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{i.email}</span>
                <span className="text-sm text-muted-foreground">
                  {t('teamScreen.validUntil', { date: formatDateSofia(i.expiresAt) })}
                </span>
              </div>
              <InvitationCancelButton workspaceId={workspaceId} invitation={i} />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

// The screen "Екип" at /workspace/team (INV-85), reached from "Кантора". The workspace is the one of GET /me (ADR-001
// §3); loading and error are the states of ADR-001 §13.
export function TeamScreen() {
  const me = useMe();
  const workspaceId = currentWorkspace(me.data)?.id;

  let body;
  if (me.isError || (me.data !== undefined && workspaceId === undefined)) {
    body = <PageState kind="error" title={t('teamScreen.loadError')} onRetry={() => void me.refetch()} />;
  } else if (workspaceId === undefined) {
    body = <PageState kind="loading" />;
  } else {
    body = <Team key={workspaceId} workspaceId={workspaceId} />;
  }

  return (
    <section className="flex flex-col gap-6">
      {/* INV-217: the start of the screen is PageHeader, as on „Кантора“: the link back to it, the title, the line. */}
      <PageHeader
        back={<Link to="/workspace">{t('teamScreen.toWorkspace')}</Link>}
        title={t('teamScreen.title')}
        description={t('teamScreen.explanation')}
      />
      {body}
    </section>
  );
}
