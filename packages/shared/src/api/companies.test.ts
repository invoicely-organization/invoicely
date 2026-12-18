import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';
import { VAT_NUMBER_REQUIRED_MESSAGE, VAT_REGISTERED_FROM_REQUIRED_MESSAGE, vatRegistrationIssue } from './companies.ts';

const LIST_PATH = '/workspaces/{workspaceId}/companies';
const WORKSPACE_ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881';
const USER_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0991';

function listRoute(): ApiRoute {
  const found = routes.find((r) => r.method === 'GET' && r.path === LIST_PATH);
  if (found === undefined) throw new Error(`no GET ${LIST_PATH} in the registry`);
  return found;
}

function querySchema(): z.ZodType {
  const query = listRoute().query;
  if (query === undefined) throw new Error('the list has no query schema');
  return query;
}

describe('GET /workspaces/{workspaceId}/companies', () => {
  test('is a read of module companies', () => {
    expect(listRoute()).toMatchObject({ module: 'companies', access: 'read', idempotencyKey: false });
    expect(listRoute().params?.safeParse({ workspaceId: WORKSPACE_ID }).success).toBe(true);
  });

  test('searches by a part of the name or of the ЕИК, without pages', () => {
    expect(querySchema().parse({})).toEqual({});
    expect(querySchema().parse({ q: 'фирма а', cursor: '100' })).toEqual({ q: 'фирма а' });
  });

  test('answers every company at once, with id, name, ЕИК, city and the names of the people with an access, no emails', () => {
    const people = [{ userId: USER_ID, fullName: 'Мария Петрова' }];
    const all = { items: [{ id: COMPANY_ID, name: 'Фирма А ЕООД', eik: '999000113', city: 'София', people }] };
    expect(listRoute().response.parse(all)).toEqual(all);
    const withMore = {
      items: [
        {
          id: COMPANY_ID,
          name: 'Фирма А ЕООД',
          eik: '999000113',
          city: 'София',
          people: [{ ...people[0], email: 'maria@petrova-acc.bg' }],
          state: 'red',
        },
      ],
      nextCursor: null,
    };
    expect(listRoute().response.parse(withMore)).toEqual(all);
    const noCity = { items: [{ id: COMPANY_ID, name: 'Фирма А ЕООД', eik: '999000113', city: null, people: [] }] };
    expect(listRoute().response.parse(noCity)).toEqual(noCity);
  });
});

describe('the VAT number and „ДДС регистрация от“ go together (ЗДДС чл. 94, ал. 2)', () => {
  test('a number without the date asks the date, a date without the number asks the number', () => {
    expect(vatRegistrationIssue({ vatNumber: 'BG208324668', vatRegisteredFrom: null })).toEqual({ path: 'vatRegisteredFrom', message: VAT_REGISTERED_FROM_REQUIRED_MESSAGE });
    expect(vatRegistrationIssue({ vatNumber: ' ', vatRegisteredFrom: '2025-06-05' })).toEqual({ path: 'vatNumber', message: VAT_NUMBER_REQUIRED_MESSAGE });
  });

  test('both or neither is a whole company', () => {
    expect(vatRegistrationIssue({ vatNumber: 'BG208324668', vatRegisteredFrom: '2025-06-05' })).toBeNull();
    expect(vatRegistrationIssue({ vatNumber: null, vatRegisteredFrom: '' })).toBeNull();
  });
});
