import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useMembers, usePendingInvitations, type Member, type PendingInvitation } from '../../services/team';
import { useCompanies, type CompanyListItem } from '../../services/companies';
import { InvitationCancelButton } from '../../fragments/team/invitation-cancel-button';
import { InviteSheet } from '../../fragments/team/invite-sheet';
import { MemberRemoveButton } from '../../fragments/team/member-remove-button';
import { PageState } from '../../components/page-state';
import { formatDateSofia } from '../../helpers/date';
import { Button } from '../../components/button';
import { FirmDot } from '../../components/firm-dot';
import { PageHeader } from '../../components/page-header';
import { t } from '../../i18n/t';

// The first column stays at the left edge while the table scrolls sideways, on the colour of its row.
const PERSON = 'sticky left-0 z-10 min-w-44 max-w-56 px-card py-3 text-left align-middle md:min-w-56';
const BOX = 'size-4 accent-primary disabled:opacity-100';

function hasCompany(scope: { allCompanies: boolean; companyIds: readonly string[] }, companyId: string): boolean {
  return scope.allCompanies || scope.companyIds.includes(companyId);
}

// A box of the table, read only in this version (the change of the companies comes later); its name says the person and
// the company for a screen reader.
function AccessBox({ checked, label }: { readonly checked: boolean; readonly label: string }) {
  return <input type="checkbox" className={BOX} checked={checked} disabled aria-label={label} readOnly />;
}

function MemberRow({ workspaceId, member, companies }: { readonly workspaceId: string; readonly member: Member; readonly companies: readonly CompanyListItem[] }) {
  return (
    <tr className="border-b">
      <th scope="row" className={`${PERSON} bg-card font-normal`}>
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold wrap-break-word">
            {member.fullName}
            {member.isSelf && <span className="font-normal text-muted-foreground"> {t('teamScreen.self')}</span>}
          </span>
          <span className="truncate text-xs text-muted-foreground">{member.email}</span>
        </span>
      </th>
      <td className="px-3 text-center">
        <AccessBox checked={member.allCompanies} label={t('teamScreen.boxAll', { name: member.fullName })} />
      </td>
      {companies.map((c) => (
        <td key={c.id} className="px-2 text-center">
          <AccessBox checked={hasCompany(member, c.id)} label={t('teamScreen.box', { name: member.fullName, company: c.name })} />
        </td>
      ))}
      <td className="px-card text-right">{member.canRemove && <MemberRemoveButton workspaceId={workspaceId} member={member} />}</td>
    </tr>
  );
}

function InvitationRow({
  workspaceId,
  invitation,
  companies,
}: {
  readonly workspaceId: string;
  readonly invitation: PendingInvitation;
  readonly companies: readonly CompanyListItem[];
}) {
  return (
    <tr className="border-b bg-secondary last:border-0">
      <th scope="row" className={`${PERSON} bg-secondary font-normal`}>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{invitation.email}</span>
          <span className="text-xs text-muted-foreground">
            {t('teamScreen.invitationUntil', { date: formatDateSofia(invitation.expiresAt) })}
          </span>
        </span>
      </th>
      <td className="px-3 text-center">
        <AccessBox checked={invitation.allCompanies} label={t('teamScreen.boxAll', { name: invitation.email })} />
      </td>
      {companies.map((c) => (
        <td key={c.id} className="px-2 text-center">
          <AccessBox checked={hasCompany(invitation, c.id)} label={t('teamScreen.box', { name: invitation.email, company: c.name })} />
        </td>
      ))}
      <td className="px-card text-right">
        <InvitationCancelButton workspaceId={workspaceId} invitation={invitation} />
      </td>
    </tr>
  );
}

// The table of „Хора и достъп“ (the prototype's PeopleA): a row per member and per pending invitation; the columns
// are the person (name, email, „(ти)“), „Всички фирми“ and a column per company. Wider than the screen, it scrolls
// sideways inside its white card, with the people column at the left edge; the page itself never scrolls sideways.
function PeopleTable({
  workspaceId,
  members,
  invitations,
  companies,
}: {
  readonly workspaceId: string;
  readonly members: readonly Member[];
  readonly invitations: readonly PendingInvitation[];
  readonly companies: readonly CompanyListItem[];
}) {
  return (
    <div className="max-w-full overflow-x-auto rounded-3xl bg-card">
      <table className="w-full text-sm" aria-label={t('teamScreen.title')}>
        <thead>
          <tr className="border-b align-bottom">
            <th scope="col" className={`${PERSON} bg-card font-medium text-muted-foreground`}>
              {t('teamScreen.person')}
            </th>
            <th scope="col" className="px-3 py-3 text-center font-semibold whitespace-nowrap">
              {t('teamScreen.allCompanies')}
            </th>
            {companies.map((c) => (
              <th key={c.id} scope="col" className="px-2 py-3 font-medium">
                <span className="flex w-24 flex-col items-center gap-1 text-center text-xs wrap-break-word">
                  <FirmDot name={c.name} />
                  {c.name}
                </span>
              </th>
            ))}
            <th scope="col">
              <span className="sr-only">{t('teamScreen.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <MemberRow key={m.userId} workspaceId={workspaceId} member={m} companies={companies} />
          ))}
          {invitations.map((i) => (
            <InvitationRow key={i.id} workspaceId={workspaceId} invitation={i} companies={companies} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function People({ workspaceId }: { readonly workspaceId: string }) {
  const members = useMembers(workspaceId);
  const invitations = usePendingInvitations(workspaceId);
  const companies = useCompanies(workspaceId, '');
  const [inviting, setInviting] = useState(false);
  const queries = [members, invitations, companies];

  // The error is for a first load: a refresh in the background that fails keeps the table shown.
  if (queries.some((q) => q.isError && q.data === undefined)) {
    return (
      <PageState
        kind="error"
        title={t('teamScreen.loadError')}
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
        title={t('teamScreen.title')}
        description={t('teamScreen.explanation')}
        actions={
          <Button type="button" onClick={() => setInviting(true)}>
            <Plus aria-hidden="true" />
            {t('teamInvite.invite')}
          </Button>
        }
      />
      <PeopleTable workspaceId={workspaceId} members={members.data.items} invitations={invitations.data.items} companies={companies.data} />
      <InviteSheet workspaceId={workspaceId} companies={companies.data} open={inviting} onOpenChange={setInviting} />
    </>
  );
}

// „Хора и достъп“ (/w/$workspaceId/people, at the bottom of the sidebar, for a member with all companies): who works
// with which companies, the pending invitations and „Покани“. Loading and error are the usual states of a screen.
export function PeopleScreen({ workspaceId }: { readonly workspaceId: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-6">
      <People key={workspaceId} workspaceId={workspaceId} />
    </section>
  );
}
