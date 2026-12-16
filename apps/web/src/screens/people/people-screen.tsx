import { useState } from 'react';
import { CircleAlertIcon, Plus } from 'lucide-react';
import { useMembers, usePendingInvitations } from '../../services/people';
import { useCompanies } from '../../services/companies';
import { Alert, AlertDescription } from '../../components/alert';
import { InviteSheet } from '../../fragments/people/invite-sheet';
import { PeopleTable } from '../../fragments/people/people-table';
import { useChangeCompanies } from '../../fragments/people/use-change-companies';
import { PageState } from '../../components/page-state';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

function People({ workspaceId }: { readonly workspaceId: string }) {
  const members = useMembers(workspaceId);
  const invitations = usePendingInvitations(workspaceId);
  const companies = useCompanies(workspaceId, '');
  const [inviting, setInviting] = useState(false);
  const { changing, refusal, change } = useChangeCompanies(workspaceId);
  const queries = [members, invitations, companies];

  // The error is for a first load: a refresh in the background that fails keeps the table shown.
  if (queries.some((q) => q.isError && q.data === undefined)) {
    return (
      <PageState
        kind="error"
        title={t('peopleScreen.loadError')}
        onRetry={() => {
          for (const q of queries) void q.refetch();
        }}
      />
    );
  }
  if (members.data === undefined || invitations.data === undefined || companies.data === undefined) {
    return <PageState kind="loading" />;
  }

  return (
    <>
      <PageHeader
        title={t('peopleScreen.title')}
        description={t('peopleScreen.explanation')}
        actions={
          <Button type="button" onClick={() => setInviting(true)}>
            <Plus aria-hidden="true" />
            {t('peopleInvite.invite')}
          </Button>
        }
      />
      {refusal !== null && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{refusal}</p>
          </AlertDescription>
        </Alert>
      )}
      <PeopleTable
        workspaceId={workspaceId}
        members={members.data.items}
        invitations={invitations.data.items}
        companies={companies.data}
        changing={changing}
        onChange={(member, companies) => void change(member, companies)}
      />
      <InviteSheet workspaceId={workspaceId} companies={companies.data} open={inviting} onOpenChange={setInviting} />
    </>
  );
}

// „Хора и достъп“ (/w/$workspaceId/people, at the bottom of the sidebar, for a member with all companies): who works
// with which companies, changed with the boxes, the pending invitations and „Покани“. Loading and error are the usual states of a screen.
export function PeopleScreen({ workspaceId }: { readonly workspaceId: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-6">
      <People key={workspaceId} workspaceId={workspaceId} />
    </section>
  );
}
