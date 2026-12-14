// The list of the companies of a workspace on „/“ and in the switcher: the route of the registry, its query and its answer.
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import type { ApiRoute } from './route.ts';
import { routes } from './routes.ts';

const LIST_PATH = '/workspaces/{workspaceId}/companies';
const WORKSPACE_ID = '0193d4f1-2b3c-7d4e-8f5a-6b7c8d9e0f1a';
const COMPANY_ID = '0193d4f1-6a2b-7c3d-8e4f-5a6b7c8d0881';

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

  test('searches by a part of the name or of the ЕИК and pages by a cursor', () => {
    expect(querySchema().safeParse({}).success).toBe(true);
    expect(querySchema().safeParse({ q: 'фирма а', cursor: '100' }).success).toBe(true);
    expect(querySchema().safeParse({ cursor: 'abc' }).success).toBe(false);
  });

  test('answers a page of companies with id, name and ЕИК only', () => {
    const page = { items: [{ id: COMPANY_ID, name: 'Фирма А ЕООД', eik: '999000113' }], nextCursor: null };
    expect(listRoute().response.parse(page)).toEqual(page);
    const withState = { items: [{ id: COMPANY_ID, name: 'Фирма А ЕООД', eik: '999000113', state: 'red' }], nextCursor: null };
    expect(listRoute().response.parse(withState)).toEqual(page);
  });

  test('the dashboard and the move of a company are gone from the registry', () => {
    const paths = routes.map((r) => r.path);
    expect(paths).not.toContain('/workspaces/{workspaceId}/dashboard');
    expect(paths.some((p) => p.includes('/transfers'))).toBe(false);
  });
});
