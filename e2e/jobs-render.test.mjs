// INV-84 К14 and "Готово е, когато": "в render.yaml е само услугата на api". Agent notes: "Отделен invoicely-worker в
// render.yaml няма" (the decision of Yoan of 30.11.2026); staging step 5: "В Render има само услугата на api, без отделен
// worker. Логът на api показва, че фоновите задачи са тръгнали". The setting itself is checked in
// apps/api/src/common/config/jobs-setting.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('К14 / staging step 5: render.yaml has no separate worker, and the api has JOBS_ENABLED=true', () => {
  const doc = yaml.load(readFileSync(join(root, 'render.yaml'), 'utf8'));
  const services = doc.services ?? [];
  assert.deepEqual(services.filter((s) => s.type === 'worker'), []); // "Отделен invoicely-worker в render.yaml няма"
  assert.deepEqual(services.map((s) => s.name).sort(), ['invoicely-api', 'invoicely-web']); // only the api and the web
  const api = services.find((s) => s.name === 'invoicely-api');
  const setting = (api.envVars ?? []).find((e) => e.key === 'JOBS_ENABLED');
  assert.equal(String(setting?.value), 'true'); // К14: the api takes the background jobs
  assert.notEqual(setting?.sync, false, 'JOBS_ENABLED is not a secret: its value is in render.yaml');
});
