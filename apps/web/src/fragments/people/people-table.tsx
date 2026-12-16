import { useId } from 'react';
import type { CompanyListItem } from '../../services/companies';
import type { Member, MemberCompanies, PendingInvitation } from '../../services/people';
import { formatDateSofia } from '../../helpers/date';
import { TableCheckbox } from '../../components/checkbox';
import { FirmDot } from '../../components/firm-dot';
import { InvitationCancelButton } from './invitation-cancel-button';
import { MemberRemoveButton } from './member-remove-button';
import { t } from '../../i18n/t';

// The first column stays at the left edge while the table scrolls sideways, on the colour of its row.
const PERSON = 'sticky left-0 z-10 min-w-44 max-w-56 px-card py-3 text-left align-middle md:min-w-56';

function hasCompany(companies: MemberCompanies, companyId: string): boolean {
  return companies.allCompanies || companies.companyIds.includes(companyId);
}

type Change = (member: Member, companies: MemberCompanies) => void;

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
            {member.isSelf && <span className="font-normal text-muted-foreground"> {t('peopleScreen.self')}</span>}
          </span>
          <span className="truncate text-xs text-muted-foreground">{member.email}</span>
        </span>
      </th>
      <td className="px-3 py-1 text-center align-middle">
        <TableCheckbox
          checked={member.allCompanies}
          label={t('peopleScreen.boxAll', { name: member.fullName })}
          disabled={busy || locked}
          onChange={toggleAll}
          aria-describedby={locked ? lockId : undefined}
        />
        {/* The reason of the lock is written out, not a tooltip: a phone has no hover. */}
        {locked && (
          <span id={lockId} className="mx-auto block w-28 pb-2 text-xs text-muted-foreground">
            {t('peopleScreen.lastAllCompanies')}
          </span>
        )}
      </td>
      {companies.map((c) => (
        <td key={c.id} className="px-2 text-center">
          <TableCheckbox
            checked={hasCompany(member, c.id)}
            label={t('peopleScreen.box', { name: member.fullName, company: c.name })}
            // The boxes of the companies are locked while the member has all companies.
            disabled={busy || member.allCompanies}
            onChange={() => toggle(c.id)}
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
            {t('peopleScreen.invitationUntil', { date: formatDateSofia(invitation.expiresAt) })}
          </span>
        </span>
      </th>
      <td className="px-3 text-center">
        <TableCheckbox checked={invitation.allCompanies} label={t('peopleScreen.boxAll', { name: invitation.email })} disabled readOnly />
      </td>
      {companies.map((c) => (
        <td key={c.id} className="px-2 text-center">
          <TableCheckbox
            checked={hasCompany(invitation, c.id)}
            label={t('peopleScreen.box', { name: invitation.email, company: c.name })}
            disabled
            readOnly
          />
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
export function PeopleTable({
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
      <table className="w-full text-sm" aria-label={t('peopleScreen.title')}>
        <thead>
          <tr className="border-b align-bottom">
            <th scope="col" className={`${PERSON} bg-card font-medium text-muted-foreground`}>
              {t('peopleScreen.person')}
            </th>
            <th scope="col" className="px-3 py-3 text-center font-semibold whitespace-nowrap">
              {t('peopleScreen.allCompanies')}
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
              <span className="sr-only">{t('peopleScreen.actions')}</span>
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
