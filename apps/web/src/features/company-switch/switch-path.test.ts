// INV-90 К3 (ADR-001 §3 „Смяна на фирма“): the choice of a firm opens the list of the same section in the new firm,
// without identifiers and filters. The examples of the task and of ADR-001 §3, as they are written there. The address
// is given without its search part: the router keeps the filters there (`?status=review`), and the new address has none.
//
// Contract this test assumes: features/company-switch/switch-path.ts exports `switchPath(pathname, companyId)`, the
// pathname of the new address.
import { expect, test } from 'vitest';
import { switchPath } from './switch-path';

const A = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0a01';
const B = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d0b01';

test('К3: from /c/A/documents/123?status=review to /c/B/documents (the identifier goes, the filters go with the search part)', () => {
  expect(switchPath(`/c/${A}/documents/123`, B)).toBe(`/c/${B}/documents`);
});

test('К3: from „Срокове“ of Фирма А to „Срокове“ of Фирма Б', () => {
  expect(switchPath(`/c/${A}/deadlines`, B)).toBe(`/c/${B}/deadlines`);
});

test('К3: from /c/A/vat/2026-10 to /c/B/vat (ADR-001 §3)', () => {
  expect(switchPath(`/c/${A}/vat/2026-10`, B)).toBe(`/c/${B}/vat`);
});

test('К3: the sections of M1 keep their place: „Периоди“, „Сметкоплан“, „Номерация“', () => {
  expect(switchPath(`/c/${A}/periods`, B)).toBe(`/c/${B}/periods`);
  expect(switchPath(`/c/${A}/chart-accounts`, B)).toBe(`/c/${B}/chart-accounts`);
  expect(switchPath(`/c/${A}/numbering`, B)).toBe(`/c/${B}/numbering`);
});

test('К3: from the card of Фирма А (with or without the last slash) to the card of Фирма Б', () => {
  expect(switchPath(`/c/${A}`, B)).toBe(`/c/${B}`);
  expect(switchPath(`/c/${A}/`, B)).toBe(`/c/${B}`);
});

// INV-109 К23 changes the choice outside a firm: the firm opens on „Задачи“ (/c/B/tasks) while that point of its menu
// is on (shared/components company-nav-items.ts), as from the list of the dashboard.
test('INV-109 К23: outside a firm (the dashboard, „Кантора“, „Добави фирма“) the choice opens „Задачи“ of the firm', () => {
  expect(switchPath('/', B)).toBe(`/c/${B}/tasks`);
  expect(switchPath('/workspace', B)).toBe(`/c/${B}/tasks`);
  expect(switchPath('/workspace/team', B)).toBe(`/c/${B}/tasks`);
  expect(switchPath('/companies/new', B)).toBe(`/c/${B}/tasks`);
});

test('К3: the id of the new firm goes into the address as one safe part', () => {
  expect(switchPath(`/c/${A}/periods`, 'a/b?c')).toBe('/c/a%2Fb%3Fc/periods');
});
