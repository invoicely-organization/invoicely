import { describe, expect, test } from 'vitest';
import { decide, type InvitationToAccept, NO_CHANGES, type Snapshot, viewOf } from './access-rule.js';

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
  test('a removed member loses every access in the workspace, and his pending invitations are cancelled', () => {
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
        cancelInvitations: ['inv-georgi'],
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
        { ...maria, scope: 'all', isSelf: true, canRemove: false },
        { ...elena, scope: 'all', isSelf: false, canRemove: true },
        { ...petar, scope: ['c-stroy'], isSelf: false, canRemove: true },
      ],
      invitations: [{ id: 'inv-georgi', email: georgi.email, scope: ['c-alenmak'], expiresAt: INVITATION_EXPIRES }],
    });
  });

  test('an expired invitation is no longer pending', () => {
    const expired = { ...mariasWorkspace(maria), now: INVITATION_EXPIRES };
    expect(viewOf(expired)).toMatchObject({ manages: true, invitations: [] });
  });

  test('a member with chosen companies is refused the members, the invitations and the accesses', () => {
    expect(decide(mariasWorkspace(petar), { kind: 'readPeople' })).toEqual({
      ok: false,
      refusal: { code: 'FORBIDDEN', message: 'Само член с „всички фирми“ управлява пространството.' },
    });
    expect(decide(mariasWorkspace(elena), { kind: 'readPeople' })).toEqual({ ok: true, changes: NO_CHANGES });
  });
});
