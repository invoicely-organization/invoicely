// INV-78: one-day trial of the Commercial Register (ТР) data. К10 is the only automated test of the trial
// ("К10 има автоматичен тест с номера си в името; това е единственият тест на пробата"). К8, К9 and К11 are checked
// by the reviewer by running the script and reading the diff; К1-К7 and К12 are text in the summary.
//
// Run: node --test scripts/tr-trial/tr-trial.test.mjs
// Not part of `pnpm test`/CI: К11 allows changes only in scripts/tr-trial/. Yoan confirmed in Linear (01.12.2026) that
// the test stays outside CI and the reviewer runs it by hand with the command above.
//
// Contract (the task gives none; proposed by test-author and confirmed by Yoan in Linear, 01.12.2026):
// - scripts/tr-trial/tr-trial.mjs exports `parseCompany(raw: string)`: pure, no network; it runs the CLI only when the
//   file is executed directly, so importing it does nothing.
// - It returns { name: string, address: { district, municipality, settlement, postCode, street, streetNumber, ...more
//   parts allowed }, managers: string[], registeredOn: 'YYYY-MM-DD' }.
// - scripts/tr-trial/ holds exactly one sample registry response, `sample-response.<ext>` (.json, .xml or .html), in
//   the real format of the chosen source, written by the implementer with the made-up company below and nothing else.
//
// The company below is invented for this test (Agent notes: "измислен ЕИК с вярна контролна цифра"; no real EIK and no
// real registry answer in the repo, К11). Its values are the expected values of К10; the sample must encode them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));

// The invented company (test-author's made-up data for К10).
const FAKE_EIK = '204567893'; // made-up EIK; check digit 3 (weights 1-8: sum 234, 234 mod 11 = 3)
const FAKE = {
  name: 'Бяла Вода Консулт ЕООД',
  address: {
    district: 'София (столица)',
    municipality: 'Столична',
    settlement: 'гр. София',
    postCode: '1504',
    street: 'ул. Шипка',
    streetNumber: '34',
  },
  managers: ['Иван Петров Георгиев', 'Мария Стоянова Димитрова'],
  registeredOn: '2019-03-14',
};

function sampleFile() {
  const files = readdirSync(dir).filter((f) => /^sample-response\.(json|xml|html)$/.test(f));
  assert.equal(files.length, 1, `expected exactly one scripts/tr-trial/sample-response.{json,xml,html}, found: ${files.join(', ') || 'none'}`);
  return join(dir, files[0]);
}

async function parse() {
  const mod = await import('./tr-trial.mjs');
  assert.equal(typeof mod.parseCompany, 'function', 'tr-trial.mjs must export parseCompany(raw)');
  const raw = readFileSync(sampleFile(), 'utf8');
  return mod.parseCompany(raw);
}

test('К10: the sample response holds only the invented company, with an EIK whose check digit is valid', () => {
  const raw = readFileSync(sampleFile(), 'utf8');
  // Agent notes: invented EIK with a valid check digit; К11: no real EIK in the repo.
  assert.ok(raw.includes(FAKE_EIK), `the sample must be the invented company with EIK ${FAKE_EIK}`);
  const eiks = new Set(raw.match(/(?<!\d)\d{9}(?!\d)/g) ?? []);
  assert.deepEqual([...eiks], [FAKE_EIK], 'the sample must contain no other 9-digit EIK'); // К11
});

test('К10: the script reads the company name from the sample response', async () => {
  const company = await parse();
  assert.equal(company.name, 'Бяла Вода Консулт ЕООД'); // К10: name of the invented company
});

test('К10: the script reads the address in parts from the sample response', async () => {
  const { address } = await parse();
  assert.equal(typeof address, 'object', 'address must be an object of parts, not one string'); // К10 "адреса на части"
  assert.notEqual(address, null);
  assert.equal(address.district, 'София (столица)'); // К10: invented address
  assert.equal(address.municipality, 'Столична'); // К10
  assert.equal(address.settlement, 'гр. София'); // К10
  assert.equal(address.postCode, '1504'); // К10
  assert.equal(address.street, 'ул. Шипка'); // К10
  assert.equal(address.streetNumber, '34'); // К10
});

test('К10: the script reads the managers from the sample response', async () => {
  const company = await parse();
  assert.deepEqual(company.managers, ['Иван Петров Георгиев', 'Мария Стоянова Димитрова']); // К10: both invented managers
});

test('К10: the script reads the registration date from the sample response', async () => {
  const company = await parse();
  assert.equal(company.registeredOn, '2019-03-14'); // К10: invented registration date, LocalDate format (Речник/ADR-002 §8)
});

test('К10: the parsed company equals the invented company', async () => {
  const company = await parse();
  assert.equal(company.name, FAKE.name);
  assert.deepEqual(company.managers, FAKE.managers);
  assert.equal(company.registeredOn, FAKE.registeredOn);
  for (const [part, value] of Object.entries(FAKE.address)) assert.equal(company.address[part], value, `address.${part}`);
});
