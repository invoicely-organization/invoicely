// INV-94 К7: the fake VIES of the stack answers from e2e/fixtures/vies.json, by ЕИК, at the address the stack gives
// (E2E_VIES_URL; the api gets the same in VIES_URL). Contract: GET {VIES_URL}/rest-api/ms/BG/vat/{ЕИК} answers the
// record "BG{ЕИК}" of the file, else the record "*", with its status and body.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../support/test';
import { isLocal, repoRoot, viesUrl } from '../support/env';

test.skip(!isLocal, 'local stack only');

interface Recorded {
  status: number;
  body: Record<string, unknown>;
}
const fixture = JSON.parse(readFileSync(join(repoRoot(), 'e2e/fixtures/vies.json'), 'utf8')) as Record<string, Recorded>;

test('К7: the fake VIES answers Фирма Г from e2e/fixtures/vies.json', async () => {
  const res = await fetch(`${viesUrl()}/rest-api/ms/BG/vat/204567893`);
  const recorded = fixture.BG204567893;
  expect(recorded).toBeDefined();
  expect(res.status).toBe(recorded?.status); // e2e/fixtures/vies.json "BG204567893"
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toEqual(recorded?.body);
  expect(body.name).toBe('Фирма Г ЕООД'); // doc S-03: "Фирма Г ЕООД"
  expect(body.address).toBe('ул. Тестова 1, 1000 София'); // doc S-03: the address on one line
});

test('К7: the fake VIES answers "no data" for every other ЕИК', async () => {
  // 206123451: a made-up ЕИК with a valid check digit that is not in the file.
  const res = await fetch(`${viesUrl()}/rest-api/ms/BG/vat/206123451`);
  const recorded = fixture['*'];
  expect(res.status).toBe(recorded?.status); // e2e/fixtures/vies.json "*"; doc: "всеки друг: няма данни"
  expect(await res.json()).toEqual(recorded?.body);
});
