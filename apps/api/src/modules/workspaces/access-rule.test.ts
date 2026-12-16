import { describe, expect, test } from 'vitest';
import {
  closedInvitation,
  decide,
  type InvitationToAccept,
  memberView,
  NO_CHANGES,
  peopleOf,
  registrationName,
  type Snapshot,
  viewOf,
} from './access-rule.js';

// The people of the prototype (branch prototype/vhod-firmi-i-dostap): Йоан with two companies of his own, Мария with
// her accounting office (Елена her colleague, Петър her client who sees only his company).
const NOW = new Date('2026-12-16T10:00:00Z');
const yoan = { userId: 'yoan', email: 'yoan@futurex.bg', fullName: 'Йоан Димитров' };
const maria = { userId: 'maria', email: 'maria@petrova-acc.bg', fullName: 'Мария Петрова' };
const elena = { userId: 'elena', email: 'elena@petrova-acc.bg', fullName: 'Елена Иванова' };
const petar = { userId: 'petar', email: 'petar@petrovstroy.bg', fullName: 'Петър Петров' };
// Георги is new: Мария invites him for „Ален Мак АД“ only.
const georgi = { userId: 'georgi', email: 'georgi@alenmak.bg', fullName: 'Георги Стоянов' };
const INVITATION_EXPIRES = new Date('2026-12-23T10:00:00Z');

// Йоан's workspace: he alone, with „Фючър Екс ЕООД“ and „Дими Консулт ООД“.
function yoansWorkspace(actor: { userId: string; email: string }, hasOwnWorkspace = true): Snapshot {
  return {
    actor: { userId: actor.userId, email: actor.email, hasOwnWorkspace },
    members: [{ ...yoan, scope: 'all' }],
    companyIds: ['c-futurex', 'c-dimi'],
    invitations: [],
    updatedBy: { userId: 'yoan', fullName: 'Йоан Димитров' },
    now: NOW,
  };
}

// Мария's workspace: she and Елена with all companies, Петър only with „Петров Строй ЕООД“ (c-stroy), and Георги's
// pending invitation for „Ален Мак АД“ (c-alenmak).
function mariasWorkspace(actor: { userId: string; email: string }, hasOwnWorkspace = true): Snapshot {
  return {
    actor: { userId: actor.userId, email: actor.email, hasOwnWorkspace },
    members: [
      { ...maria, scope: 'all' },
      { ...elena, scope: 'all' },
      { ...petar, scope: ['c-stroy'] },
    ],
    companyIds: ['c-roza', 'c-kargo', 'c-stroy', 'c-alenmak'],
    invitations: [
      { id: 'inv-georgi', email: georgi.email, scope: ['c-alenmak'], createdBy: 'maria', expiresAt: INVITATION_EXPIRES },
    ],
    // Мария renamed it to „Счетоводна кантора Петрова“.
    updatedBy: { userId: 'maria', fullName: 'Мария Петрова' },
    now: NOW,
  };
}

// Йоан's invitation for Мария, as the link finds it.
function invitationOfYoan(change: Partial<InvitationToAccept> = {}): InvitationToAccept {
  return {
    id: 'inv-maria',
    email: 'Maria@Petrova-Acc.bg',
    scope: 'all',
    createdBy: 'yoan',
    expiresAt: INVITATION_EXPIRES,
    acceptedAt: null,
    cancelledAt: null,
    ...change,
  };
}

describe('the access rule: invitations', () => {
  test('Йоан invites Мария with all companies', () => {
    expect(decide(yoansWorkspace(yoan), { kind: 'invite', email: 'maria@petrova-acc.bg', scope: 'all' })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, createInvitation: { email: 'maria@petrova-acc.bg', scope: 'all' } },
    });
  });

  test('Мария invites Георги for „Ален Мак АД“; Петър with the forwarded link is refused; Георги accepts and has exactly one access', () => {
    expect(decide(mariasWorkspace(maria), { kind: 'invite', email: georgi.email, scope: ['c-alenmak'] })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, createInvitation: { email: georgi.email, scope: ['c-alenmak'] } },
    });
    const invitation = invitationOfYoan({ id: 'inv-georgi', email: georgi.email, scope: ['c-alenmak'], createdBy: 'maria' });
    expect(decide(mariasWorkspace(petar), { kind: 'accept', invitation })).toEqual({
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Поканата е за друг имейл' },
    });
    expect(decide(mariasWorkspace(georgi, false), { kind: 'accept', invitation })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        addMembers: [{ userId: 'georgi', allCompanies: false }],
        grant: [{ userId: 'georgi', companyId: 'c-alenmak', grantedBy: 'maria' }],
        acceptInvitation: 'inv-georgi',
        createOwnWorkspace: true,
      },
    });
  });

  test('an invitation for chosen companies without a company, or with a company of another workspace, is refused', () => {
    expect(decide(mariasWorkspace(maria), { kind: 'invite', email: georgi.email, scope: [] })).toEqual({
      ok: false,
      refusal: { code: 'VALIDATION_FAILED', message: 'Избери поне една фирма.' },
    });
    // „Фючър Екс ЕООД“ is Йоан's, not of Мария's workspace: the same answer as for a company that does not exist.
    for (const companyId of ['c-futurex', 'c-none']) {
      expect(decide(mariasWorkspace(maria), { kind: 'invite', email: georgi.email, scope: ['c-alenmak', companyId] })).toEqual({
        ok: false,
        refusal: { code: 'VALIDATION_FAILED', message: 'Няма такава фирма в пространството.' },
      });
    }
  });

  test('Мария accepts: she joins with all companies, gets an access to both of his companies and keeps her own workspace', () => {
    expect(decide(yoansWorkspace(maria), { kind: 'accept', invitation: invitationOfYoan() })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        addMembers: [{ userId: 'maria', allCompanies: true }],
        grant: [
          { userId: 'maria', companyId: 'c-futurex', grantedBy: 'yoan' },
          { userId: 'maria', companyId: 'c-dimi', grantedBy: 'yoan' },
        ],
        acceptInvitation: 'inv-maria',
      },
    });
  });

  test('an invitation for a member is refused, whatever the case of the email', () => {
    expect(decide(mariasWorkspace(maria), { kind: 'invite', email: 'Elena@Petrova-Acc.bg', scope: 'all' })).toEqual({
      ok: false,
      refusal: { code: 'ALREADY_MEMBER', message: 'Elena@Petrova-Acc.bg вече е член на пространството' },
    });
  });

  test('an expired, cancelled, used or foreign invitation is refused with its text', () => {
    const refusal = (invitation: InvitationToAccept, actor = maria) =>
      decide(yoansWorkspace(actor), { kind: 'accept', invitation });
    expect(refusal(invitationOfYoan({ expiresAt: NOW }))).toEqual({
      ok: false,
      refusal: { code: 'INVITATION_UNAVAILABLE', message: 'Поканата е изтекла. Поискай нова.' },
    });
    expect(refusal(invitationOfYoan({ cancelledAt: NOW }))).toEqual({
      ok: false,
      refusal: { code: 'INVITATION_UNAVAILABLE', message: 'Поканата е отменена' },
    });
    expect(refusal(invitationOfYoan({ acceptedAt: NOW }))).toEqual({
      ok: false,
      refusal: { code: 'INVITATION_UNAVAILABLE', message: 'Поканата вече е използвана' },
    });
    // Петър opens the link Мария forwarded to him.
    expect(refusal(invitationOfYoan(), petar)).toEqual({
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Поканата е за друг имейл' },
    });
  });

  test('the card of a link refuses a cancelled, used or expired invitation with the text of its acceptance', () => {
    expect(closedInvitation(invitationOfYoan(), NOW)).toBeNull();
    expect(closedInvitation(invitationOfYoan({ cancelledAt: NOW, acceptedAt: NOW, expiresAt: NOW }), NOW)).toEqual({
      code: 'INVITATION_UNAVAILABLE',
      message: 'Поканата е отменена',
    });
    expect(closedInvitation(invitationOfYoan({ acceptedAt: NOW, expiresAt: NOW }), NOW)).toEqual({
      code: 'INVITATION_UNAVAILABLE',
      message: 'Поканата вече е използвана',
    });
    expect(closedInvitation(invitationOfYoan({ expiresAt: NOW }), NOW)).toEqual({
      code: 'INVITATION_UNAVAILABLE',
      message: 'Поканата е изтекла. Поискай нова.',
    });
  });

  test('a member who opens an invitation to his own workspace is refused', () => {
    expect(decide(mariasWorkspace(elena), { kind: 'accept', invitation: invitationOfYoan({ email: elena.email }) })).toEqual({
      ok: false,
      refusal: { code: 'ALREADY_MEMBER', message: 'Вече си член на това пространство' },
    });
  });

  test('a new user who accepts an invitation gets an empty workspace of his own too', () => {
    const invitation = invitationOfYoan({ email: georgi.email });
    const decision = decide(yoansWorkspace(georgi, false), { kind: 'accept', invitation });
    expect(decision).toMatchObject({ ok: true, changes: { createOwnWorkspace: true, acceptInvitation: 'inv-maria' } });
    expect(decide(yoansWorkspace(maria), { kind: 'accept', invitation: invitationOfYoan() })).toMatchObject({
      changes: { createOwnWorkspace: false },
    });
  });
});

describe('the access rule: members', () => {
  test('a removed member loses every access in the workspace; the invitations he made stay', () => {
    expect(decide(mariasWorkspace(elena), { kind: 'removeMember', userId: 'maria' })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        removeMembers: ['maria'],
        revoke: [
          { userId: 'maria', companyId: 'c-roza' },
          { userId: 'maria', companyId: 'c-kargo' },
          { userId: 'maria', companyId: 'c-stroy' },
          { userId: 'maria', companyId: 'c-alenmak' },
        ],
      },
    });
    expect(decide(mariasWorkspace(maria), { kind: 'removeMember', userId: 'petar' })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, removeMembers: ['petar'], revoke: [{ userId: 'petar', companyId: 'c-stroy' }] },
    });
  });

  test('the last member with all companies is not removed, and nobody removes himself', () => {
    expect(decide(yoansWorkspace(yoan), { kind: 'removeMember', userId: 'yoan' })).toEqual({
      ok: false,
      refusal: {
        code: 'LAST_ALL_COMPANIES_MEMBER',
        message: 'В пространството трябва да остане поне един член с „всички фирми“.',
      },
    });
    expect(decide(mariasWorkspace(maria), { kind: 'removeMember', userId: 'maria' })).toEqual({
      ok: false,
      refusal: { code: 'CANNOT_LEAVE', message: 'Не можеш да премахнеш себе си от пространството.' },
    });
  });

  test('a member without all companies does not invite, remove, create companies or rename the workspace', () => {
    const notManager = {
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Само член с „всички фирми“ управлява пространството.' },
    };
    expect(decide(mariasWorkspace(petar), { kind: 'invite', email: 'ivan@petrovstroy.bg', scope: ['c-stroy'] })).toEqual(
      notManager,
    );
    expect(decide(mariasWorkspace(petar), { kind: 'removeMember', userId: 'elena' })).toEqual(notManager);
    expect(decide(mariasWorkspace(petar), { kind: 'cancelInvitation', invitationId: 'inv-georgi' })).toEqual(notManager);
    expect(decide(mariasWorkspace(petar), { kind: 'createCompany', companyId: 'c-new' })).toEqual(notManager);
    expect(decide(mariasWorkspace(petar), { kind: 'rename' })).toEqual(notManager);
    expect(decide(mariasWorkspace(elena), { kind: 'rename' })).toEqual({ ok: true, changes: NO_CHANGES });
  });

  test('one who is not a member does not act in the workspace', () => {
    expect(decide(mariasWorkspace(yoan), { kind: 'invite', email: 'ivan@futurex.bg', scope: 'all' })).toEqual({
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Нямаш достъп до това пространство' },
    });
  });
});

// The workspace after a change of the companies of a member: his scope as the rule left it.
function withScope(snapshot: Snapshot, userId: string, scope: 'all' | string[]): Snapshot {
  return { ...snapshot, members: snapshot.members.map((m) => (m.userId === userId ? { ...m, scope } : m)) };
}

describe('the access rule: the companies of a member', () => {
  test('Мария takes „всички фирми“ away from Елена: Елена is left without companies; Мария checks two and Елена has exactly two active accesses', () => {
    expect(decide(mariasWorkspace(maria), { kind: 'changeCompanies', userId: 'elena', scope: [] })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        updateMembers: [{ userId: 'elena', allCompanies: false }],
        revoke: [
          { userId: 'elena', companyId: 'c-roza' },
          { userId: 'elena', companyId: 'c-kargo' },
          { userId: 'elena', companyId: 'c-stroy' },
          { userId: 'elena', companyId: 'c-alenmak' },
        ],
      },
    });
    const withoutCompanies = withScope(mariasWorkspace(maria), 'elena', []);
    expect(decide(withoutCompanies, { kind: 'changeCompanies', userId: 'elena', scope: ['c-roza'] })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, grant: [{ userId: 'elena', companyId: 'c-roza', grantedBy: 'maria' }] },
    });
    const withRoza = withScope(mariasWorkspace(maria), 'elena', ['c-roza']);
    expect(decide(withRoza, { kind: 'changeCompanies', userId: 'elena', scope: ['c-roza', 'c-kargo'] })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, grant: [{ userId: 'elena', companyId: 'c-kargo', grantedBy: 'maria' }] },
    });
  });
  test('„Всички фирми“ gives an access to every company, and the next new company gives one to it too', () => {
    expect(decide(mariasWorkspace(maria), { kind: 'changeCompanies', userId: 'petar', scope: 'all' })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        updateMembers: [{ userId: 'petar', allCompanies: true }],
        grant: [
          { userId: 'petar', companyId: 'c-roza', grantedBy: 'maria' },
          { userId: 'petar', companyId: 'c-kargo', grantedBy: 'maria' },
          { userId: 'petar', companyId: 'c-alenmak', grantedBy: 'maria' },
        ],
      },
    });
    const petarWithAll = withScope(mariasWorkspace(maria), 'petar', 'all');
    expect(decide(petarWithAll, { kind: 'createCompany', companyId: 'c-medika' })).toMatchObject({
      ok: true,
      changes: { grant: expect.arrayContaining([{ userId: 'petar', companyId: 'c-medika', grantedBy: 'maria' }]) },
    });
  });
  test('the last member with all companies keeps them, also when he unchecks himself', () => {
    const last = {
      ok: false,
      refusal: {
        code: 'LAST_ALL_COMPANIES_MEMBER',
        message: 'В пространството трябва да остане поне един член с „всички фирми“.',
      },
    };
    expect(decide(yoansWorkspace(yoan), { kind: 'changeCompanies', userId: 'yoan', scope: ['c-futurex'] })).toEqual(last);
    const elenaWithout = withScope(mariasWorkspace(maria), 'elena', []);
    expect(decide(elenaWithout, { kind: 'changeCompanies', userId: 'maria', scope: [] })).toEqual(last);
    // While Елена still has all companies, Мария may leave them herself.
    expect(decide(mariasWorkspace(maria), { kind: 'changeCompanies', userId: 'maria', scope: ['c-roza'] })).toMatchObject({
      ok: true,
      changes: { updateMembers: [{ userId: 'maria', allCompanies: false }] },
    });
  });
  test('the member after a change of his companies: as the manager sees him, or himself once he left all companies', () => {
    expect(memberView(withScope(mariasWorkspace(maria), 'petar', 'all'), 'petar')).toEqual({
      ...petar,
      scope: 'all',
      isSelf: false,
      canRemove: true,
      canRemoveAllCompanies: true,
    });
    // Мария left „всички фирми“ herself: she may change nothing more in the workspace.
    expect(memberView(withScope(mariasWorkspace(maria), 'maria', ['c-roza']), 'maria')).toEqual({
      ...maria,
      scope: ['c-roza'],
      isSelf: true,
      canRemove: false,
      canRemoveAllCompanies: false,
    });
    // Петър sees no other member.
    expect(memberView(mariasWorkspace(petar), 'elena')).toBeUndefined();
  });

  test('a member with chosen companies changes nobody\'s companies, not even his own', () => {
    const notManager = {
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Само член с „всички фирми“ управлява пространството.' },
    };
    expect(decide(mariasWorkspace(petar), { kind: 'changeCompanies', userId: 'petar', scope: 'all' })).toEqual(notManager);
    expect(decide(mariasWorkspace(petar), { kind: 'changeCompanies', userId: 'elena', scope: ['c-stroy'] })).toEqual(notManager);
  });

  test('a company of another workspace in the list is refused, as one that does not exist; so is one who is not a member', () => {
    for (const companyId of ['c-futurex', 'c-none']) {
      expect(decide(mariasWorkspace(maria), { kind: 'changeCompanies', userId: 'petar', scope: ['c-stroy', companyId] })).toEqual({
        ok: false,
        refusal: { code: 'VALIDATION_FAILED', message: 'Няма такава фирма в пространството.' },
      });
    }
    expect(decide(mariasWorkspace(maria), { kind: 'changeCompanies', userId: 'yoan', scope: ['c-stroy'] })).toEqual({
      ok: false,
      refusal: { code: 'NOT_FOUND', message: 'Няма такъв член в пространството' },
    });
  });
});

describe('the access rule: companies and pending invitations', () => {
  test('a new company gives an access exactly to the members with all companies', () => {
    expect(decide(mariasWorkspace(elena), { kind: 'createCompany', companyId: 'c-medika' })).toEqual({
      ok: true,
      changes: {
        ...NO_CHANGES,
        grant: [
          { userId: 'maria', companyId: 'c-medika', grantedBy: 'elena' },
          { userId: 'elena', companyId: 'c-medika', grantedBy: 'elena' },
        ],
      },
    });
  });

  test('a pending invitation is cancelled; another one is not found', () => {
    expect(decide(mariasWorkspace(elena), { kind: 'cancelInvitation', invitationId: 'inv-georgi' })).toEqual({
      ok: true,
      changes: { ...NO_CHANGES, cancelInvitations: ['inv-georgi'] },
    });
    expect(decide(mariasWorkspace(elena), { kind: 'cancelInvitation', invitationId: 'inv-other' })).toEqual({
      ok: false,
      refusal: { code: 'NOT_FOUND', message: 'Няма такава чакаща покана' },
    });
  });
});

describe('the access rule: what a user sees of the workspace', () => {
  test('Петър sees only „Петров Строй ЕООД“ and the people with an access to it, without emails; no other member, invitation, company or count', () => {
    expect(viewOf(mariasWorkspace(petar))).toEqual({
      manages: false,
      companies: [
        {
          companyId: 'c-stroy',
          people: [
            { userId: 'maria', fullName: 'Мария Петрова' },
            { userId: 'elena', fullName: 'Елена Иванова' },
            { userId: 'petar', fullName: 'Петър Петров' },
          ],
        },
      ],
    });
  });

  test('Мария, with all companies, sees every member, invitation and company', () => {
    const mariaAndElena = [
      { userId: 'maria', fullName: 'Мария Петрова' },
      { userId: 'elena', fullName: 'Елена Иванова' },
    ];
    expect(viewOf(mariasWorkspace(maria))).toEqual({
      manages: true,
      companies: [
        { companyId: 'c-roza', people: mariaAndElena },
        { companyId: 'c-kargo', people: mariaAndElena },
        { companyId: 'c-stroy', people: [...mariaAndElena, { userId: 'petar', fullName: 'Петър Петров' }] },
        { companyId: 'c-alenmak', people: mariaAndElena },
      ],
      members: [
        { ...maria, scope: 'all', isSelf: true, canRemove: false, canRemoveAllCompanies: true },
        { ...elena, scope: 'all', isSelf: false, canRemove: true, canRemoveAllCompanies: true },
        { ...petar, scope: ['c-stroy'], isSelf: false, canRemove: true, canRemoveAllCompanies: true },
      ],
      invitations: [{ id: 'inv-georgi', email: georgi.email, scope: ['c-alenmak'], expiresAt: INVITATION_EXPIRES }],
      updatedBy: { userId: 'maria', fullName: 'Мария Петрова' },
    });
  });

  test('who changed the workspace last is seen only by a member with all companies', () => {
    expect(viewOf(mariasWorkspace(elena))).toMatchObject({ updatedBy: { userId: 'maria', fullName: 'Мария Петрова' } });
    expect(viewOf(mariasWorkspace(petar))).not.toHaveProperty('updatedBy');
  });

  test('the box „Всички фирми“ of the last member with all companies is locked', () => {
    expect(viewOf(yoansWorkspace(yoan))).toMatchObject({
      manages: true,
      members: [{ userId: 'yoan', canRemoveAllCompanies: false }],
    });
  });

  test('an expired invitation is no longer pending', () => {
    const expired = { ...mariasWorkspace(maria), now: INVITATION_EXPIRES };
    expect(viewOf(expired)).toMatchObject({ manages: true, invitations: [] });
  });

  test('a member with chosen companies is refused the members, the invitations and the accesses', () => {
    expect(peopleOf(mariasWorkspace(petar))).toEqual({
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Само член с „всички фирми“ управлява пространството.' },
    });
    expect(peopleOf(mariasWorkspace(elena))).toEqual({ ok: true, view: viewOf(mariasWorkspace(elena)) });
  });
});

describe('the access rule: a new user', () => {
  test('a new user gets the name of his registration, trimmed, also as the name of his own workspace', () => {
    expect(registrationName('  Ива Николова ')).toEqual({ ok: true, name: 'Ива Николова' });
    expect(registrationName('Я'.repeat(250))).toEqual({ ok: true, name: 'Я'.repeat(200) });
  });

  test('without a name the user is not created: his email is never his name', () => {
    const refusal = {
      ok: false,
      refusal: { code: 'FULL_NAME_MISSING', message: 'Профилът ти няма име. Регистрирай се отново с името си.' },
    };
    expect(registrationName(null)).toEqual(refusal);
    expect(registrationName('   ')).toEqual(refusal);
  });
});
