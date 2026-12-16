import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { CircleAlertIcon, Plus } from 'lucide-react';
import { teamKeys, useMembers, usePendingInvitations, type Member, type PendingInvitation } from '../../services/team';
import { companyKeys, useCompanies, type CompanyListItem } from '../../services/companies';
import { workspaceKeys } from '../../services/workspaces';
import { changeMemberCompanies } from '../../services/generated';
import { ApiError } from '../../helpers/api-error';
import { Alert, AlertDescription } from '../../components/alert';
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
const BOX =
  'size-5 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default';

interface Scope {
  readonly allCompanies: boolean;
  readonly companyIds: readonly string[];
}

function hasCompany(scope: Scope, companyId: string): boolean {
  return scope.allCompanies || scope.companyIds.includes(companyId);
}

// A box of the table, in a 44px square, so a finger reaches and switches it on a phone. Its name says the person and
// the company for a screen reader. Without `onChange` it only shows (an invitation, a locked box).
function AccessBox({
  checked,
  label,
  onChange,
  dim = false,
  describedBy,
}: {
  readonly checked: boolean;
  readonly label: string;
  readonly onChange?: (() => void) | undefined;
  readonly dim?: boolean;
  readonly describedBy?: string | undefined;
}) {
  return (
    <span className="mx-auto flex size-11 items-center justify-center">
      <input
        type="checkbox"
        className={`${BOX} ${dim ? 'disabled:opacity-50' : 'disabled:opacity-100'}`}
        checked={checked}
        disabled={onChange === undefined}
        onChange={onChange}
        aria-label={label}
        aria-describedby={describedBy}
      />
    </span>
  );
}

// The change of the companies of a member from the boxes: PUT .../members/{userId}/companies with the whole new scope.
// The boxes of a row wait for the answer, so the next click starts from the scope the api has. A refusal (409: the last
// member with all companies) is shown in full above the table. One who takes „Всички фирми“ away from himself no
// longer manages the workspace and goes to its home.
function useChangeCompanies(workspaceId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [changing, setChanging] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function change(member: Member, scope: Scope): Promise<void> {
    setChanging(member.userId);
    setRefusal(null);
    try {
      const changed = await changeMemberCompanies(workspaceId, member.userId, { ...scope, companyIds: [...scope.companyIds] });
      if (changed.isSelf && !changed.allCompanies) {
        await queryClient.invalidateQueries({ queryKey: workspaceKeys.me });
        await navigate({ to: '/w/$workspaceId', params: { workspaceId } });
        return;
      }
      // The lock of every „Всички фирми“ box may change with it, and the people of the companies (home, „Достъп до
      // фирмата“).
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: teamKeys.members(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: companyKeys.listAll(workspaceId) }),
        queryClient.invalidateQueries({ queryKey: workspaceKeys.me }),
      ]);
    } catch (e) {
      setRefusal(e instanceof ApiError ? e.message : t('teamScreen.notChanged'));
    } finally {
      setChanging(null);
    }
  }

  return { changing, refusal, change };
}

type Change = (member: Member, scope: Scope) => void;

function MemberRow({
  workspaceId,
  member,
  companies,
  busy,
  onChange,
}: {
  readonly workspaceId: string;
  readonly member: Member;
  readonly companies: readonly CompanyListItem[];
  readonly busy: boolean;
  readonly onChange: Change;
}) {
  const lockId = useId();
  const locked = member.allCompanies && !member.canRemoveAllCompanies;
  // Taking „Всички фирми“ away leaves the member without companies; then his companies are checked one by one.
  const toggleAll = () => onChange(member, { allCompanies: !member.allCompanies, companyIds: [] });
  const toggle = (companyId: string) =>
    onChange(member, {
      allCompanies: false,
      companyIds: member.companyIds.includes(companyId)
        ? member.companyIds.filter((id) => id !== companyId)
        : [...member.companyIds, companyId],
    });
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
      <td className="px-3 py-1 text-center align-middle">
        <AccessBox
          checked={member.allCompanies}
          label={t('teamScreen.boxAll', { name: member.fullName })}
          onChange={busy || locked ? undefined : toggleAll}
          describedBy={locked ? lockId : undefined}
        />
        {/* The reason of the lock is written out, not a tooltip: a phone has no hover. */}
        {locked && (
          <span id={lockId} className="mx-auto block w-28 pb-2 text-xs text-muted-foreground">
            {t('teamScreen.lastAllCompanies')}
          </span>
        )}
      </td>
      {companies.map((c) => (
        <td key={c.id} className="px-2 text-center">
          <AccessBox
            checked={hasCompany(member, c.id)}
            label={t('teamScreen.box', { name: member.fullName, company: c.name })}
            // The boxes of the companies are locked while the member has all companies.
            onChange={busy || member.allCompanies ? undefined : () => toggle(c.id)}
            dim={member.allCompanies}
          />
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
// are the person (name, email, „(ти)“), „Всички фирми“ and a column per company. The boxes of a member change his
// companies; those of an invitation only show it. Wider than the screen, it scrolls sideways inside its white card,
// with the people column at the left edge; the page itself never scrolls sideways (the card is `relative`, so the
// absolutely placed sr-only texts inside it are clipped by it too).
function PeopleTable({
  workspaceId,
  members,
  invitations,
  companies,
  changing,
  onChange,
}: {
  readonly workspaceId: string;
  readonly members: readonly Member[];
  readonly invitations: readonly PendingInvitation[];
  readonly companies: readonly CompanyListItem[];
  readonly changing: string | null;
  readonly onChange: Change;
}) {
  return (
    <div className="relative max-w-full overflow-x-auto rounded-3xl bg-card">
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
            <MemberRow
              key={m.userId}
              workspaceId={workspaceId}
              member={m}
              companies={companies}
              busy={changing === m.userId}
              onChange={onChange}
            />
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
  const { changing, refusal, change } = useChangeCompanies(workspaceId);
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
        onChange={(member, scope) => void change(member, scope)}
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
