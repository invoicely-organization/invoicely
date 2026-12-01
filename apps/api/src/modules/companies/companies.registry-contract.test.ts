// INV-132 К1, the api half: GET /registry/eik/{eik} of INV-82 is described in the registry of packages/shared, and the
// api answers by that description, unchanged. The answers of CompaniesService.lookupEik (the handler of the route) for a
// wrong ЕИК and for the three answers of VIES pass the response schema of the route (expectMatchesContract). VIES is
// made up; the other dependencies of the service are not used by the lookup.
import { describe, expect, test } from 'vitest';
import { routes, type ApiRoute } from '@invoicely/shared';
import { Clock } from '../../common/clock/index.js';
import { expectMatchesContract } from '../../common/contract/index.js';
import type { Database } from '../../common/db/index.js';
import type { Jobs } from '../../common/jobs/index.js';
import type { ViesAnswer, ViesClient } from '../../common/registry/index.js';
import type { ChartService } from '../chart/index.js';
import type { PeriodsService } from '../periods/index.js';
import type { WorkspacesService } from '../workspaces/index.js';
import type { CompanyRecords } from './companies.records.js';
import { CompaniesService } from './companies.service.js';

function lookupRoute(): ApiRoute {
  const found = routes.find((r) => r.method === 'GET' && r.path === '/registry/eik/{eik}');
  if (found === undefined) throw new Error('no GET /registry/eik/{eik} in the registry');
  return found;
}

function serviceWith(answer: ViesAnswer): CompaniesService {
  const vies = { lookupBg: () => Promise.resolve(answer) } as unknown as ViesClient;
  return new CompaniesService(
    {} as Database,
    new Clock(true),
    {} as WorkspacesService,
    vies,
    {} as ChartService,
    {} as PeriodsService,
    {} as CompanyRecords,
    {} as Jobs,
  );
}

describe('К1: the answer of GET /registry/eik/{eik} (INV-82) by its schema in the registry', () => {
  const cases: readonly [string, string, ViesAnswer][] = [
    ['found in VIES', '999000113', { status: 'found', name: 'Клиент Едно ООД', address: 'ул. Тестова 5, 1000 София' }],
    ['found in VIES without a name and an address', '999000113', { status: 'found', name: null, address: null }],
    ['no data in VIES', '999000145', { status: 'not_found' }],
    ['VIES does not answer', '999000161', { status: 'unavailable' }],
    ['a wrong ЕИК', '999000114', { status: 'unavailable' }],
  ];

  for (const [name, eik, answer] of cases) {
    test(`К1: ${name} (${eik})`, async () => {
      const body = await serviceWith(answer).lookupEik(eik);
      expect(() => expectMatchesContract(lookupRoute(), { status: 200, body })).not.toThrow(); // К1 "същата форма"
    });
  }

  test('К1: the answer is not changed: a wrong ЕИК has no VAT number and no VIES; a found one is BG and the ЕИК', async () => {
    expect(await serviceWith({ status: 'unavailable' }).lookupEik('999000114')).toEqual({
      eik: '999000114',
      valid: false,
      vatNumber: null,
      vies: null,
    }); // INV-82: "не се сменя"
    expect(await serviceWith({ status: 'found', name: 'Клиент Едно ООД', address: null }).lookupEik('999000113')).toEqual({
      eik: '999000113',
      valid: true,
      vatNumber: 'BG999000113',
      vies: { status: 'found', name: 'Клиент Едно ООД', address: null },
    });
  });
});
