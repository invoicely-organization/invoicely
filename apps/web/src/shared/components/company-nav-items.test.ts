// INV-109: the points and rows of the menu of a company, all in one file (company-nav-items.ts). Each has a label, an
// address, a place (`bar`, `more` or `phone`), a sentence (the rows of a panel), `enabled` and `phone`. On are „Табло“,
// „Задачи“ and the rows marked "тук" in the task; „Документи“, „Продажби“, „Контрагенти“ and „Продукти и услуги“ are
// described, but off. The menu itself (К10, К11, К14, К15, К19, К23) is tested in
// apps/web/src/screens/app-layout/app-layout.test.tsx.
//
// Contract this test assumes: company-nav-items.ts exports `companyNavItems` (id, label, to, place, hint?, enabled,
// phone), `companyNavHref(item, companyId)` (the address of the item in one company) and `companyHomePath(companyId)`
// (where a company opens, К23).
import { expect, test } from 'vitest';
import { companyHomePath, companyNavHref, type CompanyNavItem, companyNavItems } from './company-nav-items';

const ID = '0193e5a2-7b3c-7d4e-8f50-6a7b8c9d9101';

// The tables of the task: the bar, then the panel „Още“, in this order.
const BAR = [
  ['Табло', '/', true],
  ['Задачи', '/c/$companyId/tasks', true],
  ['Документи', '/c/$companyId/documents', false],
  ['Продажби', '/c/$companyId/sales', false],
] as const;
const MORE = [
  ['Данни на фирмата', 'Име, ЕИК, ДДС и адрес', '/c/$companyId', true],
  ['Срокове', 'Законовите срокове и напомнянията', '/c/$companyId/deadlines', true],
  ['Контрагенти', 'Клиенти и доставчици', '/c/$companyId/counterparties', false],
  ['Продукти и услуги', 'Какво продава фирмата и на каква цена', '/c/$companyId/products', false],
  ['Номерация', 'Началните номера на фактурите и протоколите', '/c/$companyId/numbering', true],
  ['Банкови сметки', 'Сметките, които излизат във фактурите', '/c/$companyId#bank-accounts', true],
  ['Периоди', 'Месеците на фирмата и кои са заключени', '/c/$companyId/periods', true],
  ['Сметкоплан', 'Сметките на фирмата', '/c/$companyId/chart-accounts', true],
] as const;

const of = (place: CompanyNavItem['place']) => companyNavItems.filter((item) => item.place === place);

test('К10, К11: the points of the bar, in their order, with their addresses; „Документи“ and „Продажби“ are off', () => {
  expect(of('bar').map((item) => [item.label, item.to, item.enabled])).toEqual(BAR.map((row) => [...row]));
});

test('К14, К15: the rows of „Още“, in their order, each with its sentence and address; „Контрагенти“ and „Продукти и услуги“ are off', () => {
  expect(of('more').map((item) => [item.label, item.hint, item.to, item.enabled])).toEqual(MORE.map((row) => [...row]));
});

test('К19: in v1 every point and row is also in the panel of a phone (`phone: true`); no row is only for a phone yet (INV-148 adds one)', () => {
  expect(companyNavItems.filter((item) => !item.phone)).toEqual([]);
  expect(of('phone')).toEqual([]);
});

test('К11: one file holds every point: ids are unique, and „Документи“ keeps the row INV-210 К7 reads', () => {
  const ids = companyNavItems.map((item) => item.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(companyNavItems.find((item) => item.id === 'documents')?.to).toBe('/c/$companyId/documents');
});

test('К15: the address of a row in one company, with the anchor of „Банкови сметки“', () => {
  const href = (label: string) => {
    const item = companyNavItems.find((i) => i.label === label);
    if (item === undefined) throw new Error(`no item ${label}`);
    return companyNavHref(item, ID);
  };
  expect(href('Срокове')).toBe(`/c/${ID}/deadlines`);
  expect(href('Данни на фирмата')).toBe(`/c/${ID}`);
  expect(href('Номерация')).toBe(`/c/${ID}/numbering`);
  expect(href('Периоди')).toBe(`/c/${ID}/periods`);
  expect(href('Сметкоплан')).toBe(`/c/${ID}/chart-accounts`);
  expect(href('Банкови сметки')).toBe(`/c/${ID}#bank-accounts`);
  expect(href('Табло')).toBe('/');
});

test('К23: a company opens on „Задачи“ (/c/{companyId}/tasks) while that point is on', () => {
  expect(companyHomePath(ID)).toBe(`/c/${ID}/tasks`);
});

test('К23: while „Задачи“ is off, a company opens on „Данни на фирмата“ (/c/{companyId}), as before', () => {
  const off = companyNavItems.map((item) => (item.id === 'tasks' ? { ...item, enabled: false } : item));
  expect(companyHomePath(ID, off)).toBe(`/c/${ID}`);
});
