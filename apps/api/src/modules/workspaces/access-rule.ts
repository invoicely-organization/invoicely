import { type ErrorCode, WORKSPACE_NAME_MAX } from '@invoicely/shared';

// The access rule of a workspace (ADR-0002, ADR-0005): every decision on who may do what in a workspace, and what it
// changes. A pure function, without the database and without Nest: WorkspacesService loads the snapshot in the
// transaction of the workspace (its members locked), calls `decide` and applies the changes; it decides nothing itself.

// „all“: every company of the workspace, also the future ones, and managing the workspace. Otherwise the chosen ones.
export type Scope = 'all' | readonly string[];

// The scope as the contract and the database have it: `allCompanies`, else the chosen `companyIds` (empty with all).
export interface ScopeFields {
  readonly allCompanies: boolean;
  readonly companyIds: readonly string[];
}

export function scopeOf({ allCompanies, companyIds }: ScopeFields): Scope {
  return allCompanies ? 'all' : companyIds;
}

export function scopeFields(scope: Scope): { allCompanies: boolean; companyIds: string[] } {
  return scope === 'all' ? { allCompanies: true, companyIds: [] } : { allCompanies: false, companyIds: [...scope] };
}

export interface SnapshotMember {
  readonly userId: string;
  readonly email: string;
  readonly fullName: string;
  readonly scope: Scope;
}

// An open invitation of the workspace: not accepted, not cancelled (it may have expired).
export interface SnapshotInvitation {
  readonly id: string;
  readonly email: string;
  readonly scope: Scope;
  readonly createdBy: string;
  readonly expiresAt: Date;
}

// The workspace as the one who acts sees it now. A member with all companies sees all of it; another one sees, as
// members, only himself and the people with an access to his companies (their scope only as far as his companies);
// the invitee of an invitation sees only the companies it reaches.
export interface Snapshot {
  // `email` is the confirmed email of the login; `hasOwnWorkspace`: he is a member with all companies of a workspace he
  // created.
  readonly actor: { readonly userId: string; readonly email: string; readonly hasOwnWorkspace: boolean };
  readonly members: readonly SnapshotMember[];
  readonly companyIds: readonly string[];
  readonly invitations: readonly SnapshotInvitation[];
  // Who changed the workspace last (renamed it), or created it; null for one who does not see the workspace yet (the
  // invitee before he accepts).
  readonly updatedBy: PersonWithAccess | null;
  readonly now: Date;
}

// The invitation of a link, as the one who opened it accepts it.
export interface InvitationToAccept {
  readonly id: string;
  readonly email: string;
  readonly scope: Scope;
  readonly createdBy: string;
  readonly expiresAt: Date;
  readonly acceptedAt: Date | null;
  readonly cancelledAt: Date | null;
}

export type AccessAction =
  | { readonly kind: 'invite'; readonly email: string; readonly scope: Scope }
  | { readonly kind: 'accept'; readonly invitation: InvitationToAccept }
  | { readonly kind: 'cancelInvitation'; readonly invitationId: string }
  | { readonly kind: 'removeMember'; readonly userId: string }
  // The companies of a member, his own too: „all“, or the chosen ones (none: a member without companies).
  | { readonly kind: 'changeCompanies'; readonly userId: string; readonly scope: Scope }
  | { readonly kind: 'createCompany'; readonly companyId: string }
  | { readonly kind: 'rename' };

export interface CompanyAccess {
  readonly userId: string;
  readonly companyId: string;
  readonly grantedBy: string;
}

export interface AccessChanges {
  readonly addMembers: readonly { readonly userId: string; readonly allCompanies: boolean }[];
  // Members whose „all companies“ changes; written after the grants and the revokes, because RLS lets only a member with
  // all companies write those.
  readonly updateMembers: readonly { readonly userId: string; readonly allCompanies: boolean }[];
  readonly removeMembers: readonly string[];
  readonly grant: readonly CompanyAccess[];
  // The active accesses to take away (revoked_at).
  readonly revoke: readonly Omit<CompanyAccess, 'grantedBy'>[];
  readonly createInvitation: { readonly email: string; readonly scope: Scope } | null;
  readonly cancelInvitations: readonly string[];
  readonly acceptInvitation: string | null;
  // The one who acts gets a new empty workspace of his own, with all companies: every user has one (ADR-0002).
  readonly createOwnWorkspace: boolean;
}

export const NO_CHANGES: AccessChanges = {
  addMembers: [],
  updateMembers: [],
  removeMembers: [],
  grant: [],
  revoke: [],
  createInvitation: null,
  cancelInvitations: [],
  acceptInvitation: null,
  createOwnWorkspace: false,
};

export interface Refusal {
  readonly code: ErrorCode;
  readonly message: string;
}

export type Decision = { readonly ok: true; readonly changes: AccessChanges } | { readonly ok: false; readonly refusal: Refusal };

// The texts of the refusals: they name no foreign company or person.
export const ACCESS_TEXTS = {
  alreadyMember: (email: string) => `${email} вече е член на пространството`,
  youAreMember: 'Вече си член на това пространство',
  used: 'Поканата вече е използвана',
  expired: 'Поканата е изтекла. Поискай нова.',
  cancelled: 'Поканата е отменена',
  otherEmail: 'Поканата е за друг имейл',
  memberNotFound: 'Няма такъв член в пространството',
  invitationNotPending: 'Няма такава чакаща покана',
  notMember: 'Нямаш достъп до това пространство',
  notManager: 'Само член с „всички фирми“ управлява пространството.',
  lastAllCompanies: 'В пространството трябва да остане поне един член с „всички фирми“.',
  notYourself: 'Не можеш да премахнеш себе си от пространството.',
  noCompanyChosen: 'Избери поне една фирма.',
  noSuchCompany: 'Няма такава фирма в пространството.',
  noName: 'Профилът ти няма име. Регистрирай се отново с името си.',
} as const;

function refuse(code: ErrorCode, message: string): Decision {
  return { ok: false, refusal: { code, message } };
}

function sameEmail(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function memberOf(snapshot: Snapshot, userId: string): SnapshotMember | undefined {
  return snapshot.members.find((m) => m.userId === userId);
}

// A member with all companies manages the workspace: invites, cancels, removes, creates companies, renames (ADR-0002).
function notManaging(snapshot: Snapshot): Refusal | null {
  const actor = memberOf(snapshot, snapshot.actor.userId);
  if (actor === undefined) return { code: 'FORBIDDEN', message: ACCESS_TEXTS.notMember };
  return actor.scope === 'all' ? null : { code: 'FORBIDDEN', message: ACCESS_TEXTS.notManager };
}

// Whether the workspace keeps at least one member with all companies without this one.
function othersManage(snapshot: Snapshot, userId: string): boolean {
  return snapshot.members.some((m) => m.userId !== userId && m.scope === 'all');
}

function changes(change: Partial<AccessChanges>): Decision {
  return { ok: true, changes: { ...NO_CHANGES, ...change } };
}

// The companies of the workspace a scope reaches.
function companiesOf(snapshot: Snapshot, scope: Scope): string[] {
  return scope === 'all' ? [...snapshot.companyIds] : snapshot.companyIds.filter((id) => scope.includes(id));
}

// Whether a chosen company is not of the workspace: one of another workspace gets the same answer as one that does
// not exist.
function outside(snapshot: Snapshot, companyIds: readonly string[]): boolean {
  return !companyIds.every((id) => snapshot.companyIds.includes(id));
}

// Why an invitation can no longer be accepted (cancelled, used, expired), or null while it is open: for its acceptance
// and for the card of its link.
export function closedInvitation(
  invitation: Pick<InvitationToAccept, 'expiresAt' | 'acceptedAt' | 'cancelledAt'>,
  now: Date,
): Refusal | null {
  if (invitation.cancelledAt !== null) return { code: 'INVITATION_UNAVAILABLE', message: ACCESS_TEXTS.cancelled };
  if (invitation.acceptedAt !== null) return { code: 'INVITATION_UNAVAILABLE', message: ACCESS_TEXTS.used };
  if (now.getTime() >= invitation.expiresAt.getTime()) {
    return { code: 'INVITATION_UNAVAILABLE', message: ACCESS_TEXTS.expired };
  }
  return null;
}

export function decide(snapshot: Snapshot, action: AccessAction): Decision {
  if (action.kind !== 'accept') {
    const refusal = notManaging(snapshot);
    if (refusal !== null) return { ok: false, refusal };
  }
  switch (action.kind) {
    case 'invite':
      if (snapshot.members.some((m) => sameEmail(m.email, action.email))) {
        return refuse('ALREADY_MEMBER', ACCESS_TEXTS.alreadyMember(action.email));
      }
      if (action.scope !== 'all') {
        if (action.scope.length === 0) return refuse('VALIDATION_FAILED', ACCESS_TEXTS.noCompanyChosen);
        if (outside(snapshot, action.scope)) return refuse('VALIDATION_FAILED', ACCESS_TEXTS.noSuchCompany);
      }
      return changes({ createInvitation: { email: action.email, scope: action.scope } });
    case 'accept': {
      const { invitation } = action;
      const userId = snapshot.actor.userId;
      if (!sameEmail(invitation.email, snapshot.actor.email)) return refuse('FORBIDDEN', ACCESS_TEXTS.otherEmail);
      const closed = closedInvitation(invitation, snapshot.now);
      if (closed !== null) return { ok: false, refusal: closed };
      if (memberOf(snapshot, userId) !== undefined) return refuse('ALREADY_MEMBER', ACCESS_TEXTS.youAreMember);
      return changes({
        addMembers: [{ userId, allCompanies: invitation.scope === 'all' }],
        grant: companiesOf(snapshot, invitation.scope).map((companyId) => ({
          userId,
          companyId,
          grantedBy: invitation.createdBy,
        })),
        acceptInvitation: invitation.id,
        createOwnWorkspace: !snapshot.actor.hasOwnWorkspace,
      });
    }
    case 'removeMember': {
      const target = memberOf(snapshot, action.userId);
      if (target === undefined) return refuse('NOT_FOUND', ACCESS_TEXTS.memberNotFound);
      if (target.scope === 'all' && !othersManage(snapshot, target.userId)) {
        return refuse('LAST_ALL_COMPANIES_MEMBER', ACCESS_TEXTS.lastAllCompanies);
      }
      if (target.userId === snapshot.actor.userId) return refuse('CANNOT_LEAVE', ACCESS_TEXTS.notYourself);
      return changes({
        removeMembers: [target.userId],
        revoke: companiesOf(snapshot, target.scope).map((companyId) => ({ userId: target.userId, companyId })),
      });
    }
    case 'changeCompanies': {
      const target = memberOf(snapshot, action.userId);
      if (target === undefined) return refuse('NOT_FOUND', ACCESS_TEXTS.memberNotFound);
      if (action.scope !== 'all' && outside(snapshot, action.scope)) {
        return refuse('VALIDATION_FAILED', ACCESS_TEXTS.noSuchCompany);
      }
      if (target.scope === 'all' && action.scope !== 'all' && !othersManage(snapshot, target.userId)) {
        return refuse('LAST_ALL_COMPANIES_MEMBER', ACCESS_TEXTS.lastAllCompanies);
      }
      const before = companiesOf(snapshot, target.scope);
      const after = companiesOf(snapshot, action.scope);
      const allCompanies = action.scope === 'all';
      return changes({
        updateMembers: allCompanies === (target.scope === 'all') ? [] : [{ userId: target.userId, allCompanies }],
        grant: after
          .filter((id) => !before.includes(id))
          .map((companyId) => ({ userId: target.userId, companyId, grantedBy: snapshot.actor.userId })),
        revoke: before.filter((id) => !after.includes(id)).map((companyId) => ({ userId: target.userId, companyId })),
      });
    }
    case 'cancelInvitation':
      if (!snapshot.invitations.some((i) => i.id === action.invitationId)) {
        return refuse('NOT_FOUND', ACCESS_TEXTS.invitationNotPending);
      }
      return changes({ cancelInvitations: [action.invitationId] });
    case 'createCompany':
      return changes({
        grant: snapshot.members
          .filter((m) => m.scope === 'all')
          .map((m) => ({ userId: m.userId, companyId: action.companyId, grantedBy: snapshot.actor.userId })),
      });
    case 'rename':
      return changes({});
  }
}

// The name of a new user, from his registration (user_metadata.full_name): his name and the name of his own workspace.
// Without one he is not created; his email is never his name, because others see the name.
export function registrationName(
  fullName: string | null,
): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly refusal: Refusal } {
  const name = fullName?.trim() ?? '';
  if (name === '') return { ok: false, refusal: { code: 'FULL_NAME_MISSING', message: ACCESS_TEXTS.noName } };
  return { ok: true, name: name.slice(0, WORKSPACE_NAME_MAX) };
}

// What a user sees of the workspace. The api answers only this, never rows of the database. ---------------------

export interface PersonWithAccess {
  readonly userId: string;
  readonly fullName: string;
}

// A company the user has an access to, with the people who have one: names, no emails.
export interface CompanyPeople {
  readonly companyId: string;
  readonly people: readonly PersonWithAccess[];
}

export interface ViewMember extends SnapshotMember {
  readonly isSelf: boolean;
  // The rule lets the user remove him; the screen only hides the button.
  readonly canRemove: boolean;
  // The rule lets the user take „all companies“ away from him: not from the last member with all companies.
  readonly canRemoveAllCompanies: boolean;
}

export type ViewInvitation = Omit<SnapshotInvitation, 'createdBy'>;

// A member with all companies sees every company, member and pending invitation, and who changed the workspace last.
// Another one sees only his companies and the people with an access to them: not the other members, the invitations,
// the other companies or their number, nor who changed the workspace.
export interface ManagerView {
  readonly manages: true;
  readonly companies: readonly CompanyPeople[];
  readonly members: readonly ViewMember[];
  readonly invitations: readonly ViewInvitation[];
  readonly updatedBy: PersonWithAccess | null;
}

export type WorkspaceViewOfUser = ManagerView | { readonly manages: false; readonly companies: readonly CompanyPeople[] };

function reaches(scope: Scope, companyId: string): boolean {
  return scope === 'all' || scope.includes(companyId);
}

function viewMember(snapshot: Snapshot, m: SnapshotMember): ViewMember {
  return {
    ...m,
    isSelf: m.userId === snapshot.actor.userId,
    canRemove: decide(snapshot, { kind: 'removeMember', userId: m.userId }).ok,
    canRemoveAllCompanies: decide(snapshot, { kind: 'changeCompanies', userId: m.userId, scope: [] }).ok,
  };
}

// The companies the user sees, each with the people who have an access to it.
function companiesSeen(snapshot: Snapshot, companyIds: readonly string[]): CompanyPeople[] {
  return companyIds.map((companyId) => ({
    companyId,
    people: snapshot.members
      .filter((m) => reaches(m.scope, companyId))
      .map((m) => ({ userId: m.userId, fullName: m.fullName })),
  }));
}

function managerView(snapshot: Snapshot): ManagerView {
  return {
    manages: true,
    companies: companiesSeen(snapshot, snapshot.companyIds),
    members: snapshot.members.map((m) => viewMember(snapshot, m)),
    invitations: snapshot.invitations
      .filter((i) => snapshot.now.getTime() < i.expiresAt.getTime())
      .map((i) => ({ id: i.id, email: i.email, scope: i.scope, expiresAt: i.expiresAt })),
    updatedBy: snapshot.updatedBy,
  };
}

export function viewOf(snapshot: Snapshot): WorkspaceViewOfUser {
  const actor = memberOf(snapshot, snapshot.actor.userId);
  if (actor === undefined) return { manages: false, companies: [] };
  if (actor.scope !== 'all') return { manages: false, companies: companiesSeen(snapshot, actor.scope) };
  return managerView(snapshot);
}

// The members, the pending invitations and the accesses of the workspace: only for a member with all companies.
export function peopleOf(
  snapshot: Snapshot,
): { readonly ok: true; readonly view: ManagerView } | { readonly ok: false; readonly refusal: Refusal } {
  const refusal = notManaging(snapshot);
  return refusal === null ? { ok: true, view: managerView(snapshot) } : { ok: false, refusal };
}

// A member as the user sees him, with what the rule lets the user do to him: for a member with all companies any
// member, for another one only himself (after he left all companies himself, he may change nothing more).
export function memberView(snapshot: Snapshot, userId: string): ViewMember | undefined {
  const target = memberOf(snapshot, userId);
  if (target === undefined) return undefined;
  if (userId !== snapshot.actor.userId && memberOf(snapshot, snapshot.actor.userId)?.scope !== 'all') return undefined;
  return viewMember(snapshot, target);
}
