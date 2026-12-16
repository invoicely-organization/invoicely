import { describe, expect, test } from 'vitest';
import { changeMemberCompanies, createInvitationSchema, getInvitationCard, invitationSchema, memberSchema } from './team.ts';

const ALEN_MAK = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881';
const PETROV_STROY = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0882';

function issues(body: unknown): { path: string; message: string }[] {
  const result = createInvitationSchema.safeParse(body);
  return result.success ? [] : result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

describe('the scope of a new invitation', () => {
  test('is all companies, without a list', () => {
    expect(createInvitationSchema.parse({ email: ' georgi@alenmak.bg ', allCompanies: true })).toEqual({
      email: 'georgi@alenmak.bg',
      allCompanies: true,
      companyIds: [],
    });
  });

  test('or the chosen companies, each once', () => {
    expect(
      createInvitationSchema.parse({
        email: 'georgi@alenmak.bg',
        allCompanies: false,
        companyIds: [ALEN_MAK, PETROV_STROY, ALEN_MAK],
      }),
    ).toEqual({ email: 'georgi@alenmak.bg', allCompanies: false, companyIds: [ALEN_MAK, PETROV_STROY] });
  });

  test('chosen companies need at least one', () => {
    expect(issues({ email: 'georgi@alenmak.bg', allCompanies: false, companyIds: [] })).toEqual([
      { path: 'companyIds', message: 'Избери поне една фирма.' },
    ]);
    expect(issues({ email: 'georgi@alenmak.bg', allCompanies: false })).toEqual([
      { path: 'companyIds', message: 'Избери поне една фирма.' },
    ]);
  });

  test('all companies take no list, and the choice itself is required', () => {
    expect(issues({ email: 'georgi@alenmak.bg', allCompanies: true, companyIds: [ALEN_MAK] })).toEqual([
      { path: 'companyIds', message: '„Всички фирми“ е без избрани фирми.' },
    ]);
    expect(issues({ email: 'georgi@alenmak.bg' }).map((i) => i.path)).toEqual(['allCompanies']);
    expect(issues({ email: 'georgi@alenmak.bg', allCompanies: false, companyIds: ['c-1'] }).map((i) => i.path)).toEqual([
      'companyIds.0',
    ]);
  });
});

describe('a pending invitation', () => {
  test('carries its scope', () => {
    const chosen = {
      id: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c03',
      email: 'georgi@alenmak.bg',
      allCompanies: false,
      companyIds: [ALEN_MAK],
      expiresAt: '2026-12-23T10:00:00Z',
    };
    expect(invitationSchema.parse(chosen)).toEqual(chosen);
  });
});

describe('GET /invitations/{token}, the card of the link before the login', () => {
  test('says who invites, where and to which companies, with no other email', () => {
    expect(getInvitationCard).toMatchObject({ method: 'GET', path: '/invitations/{token}', module: 'workspaces' });
    const card = {
      inviterName: 'Мария Петрова',
      workspaceName: 'Петрова Акаунтинг',
      email: 'georgi@alenmak.bg',
      allCompanies: false,
      companyNames: ['Ален Мак АД'],
      expiresAt: '2026-12-23T10:00:00Z',
    };
    expect(getInvitationCard.response.parse({ ...card, inviterEmail: 'maria@petrova-acc.bg', members: [] })).toEqual(card);
  });
});

describe('PUT /workspaces/{workspaceId}/members/{userId}/companies, the companies of a member', () => {
  const body = changeMemberCompanies.body;

  test('sets all companies, or the chosen ones, each once', () => {
    expect(changeMemberCompanies).toMatchObject({
      method: 'PUT',
      path: '/workspaces/{workspaceId}/members/{userId}/companies',
      module: 'workspaces',
      access: 'write',
    });
    expect(body.parse({ allCompanies: true })).toEqual({ allCompanies: true, companyIds: [] });
    expect(body.parse({ allCompanies: false, companyIds: [ALEN_MAK, PETROV_STROY, ALEN_MAK] })).toEqual({
      allCompanies: false,
      companyIds: [ALEN_MAK, PETROV_STROY],
    });
  });

  test('without „Всички фирми“ and without a company the member stays, without companies', () => {
    expect(body.parse({ allCompanies: false, companyIds: [] })).toEqual({ allCompanies: false, companyIds: [] });
  });

  test('all companies take no list, and the choice itself is required', () => {
    const result = body.safeParse({ allCompanies: true, companyIds: [ALEN_MAK] });
    expect(result.success ? [] : result.error.issues.map((i) => i.message)).toEqual(['„Всички фирми“ е без избрани фирми.']);
    expect(body.safeParse({ companyIds: [ALEN_MAK] }).success).toBe(false);
  });

  test('answers the member as he is after the change; the last member with all companies is a 409 with its text', () => {
    const elena = {
      userId: '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c05',
      fullName: 'Елена Иванова',
      email: 'elena@petrova-acc.bg',
      allCompanies: false,
      companyIds: [ALEN_MAK],
      isSelf: false,
      canRemove: true,
      canRemoveAllCompanies: true,
    };
    expect(changeMemberCompanies.response.parse(elena)).toEqual(elena);
    expect(memberSchema.safeParse({ ...elena, canRemoveAllCompanies: undefined }).success).toBe(false);
    expect(changeMemberCompanies.errors).toContain('LAST_ALL_COMPANIES_MEMBER');
  });
});
