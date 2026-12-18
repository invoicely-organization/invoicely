// Where the fields of an expense are on the pages of its file, as the drawer shows them over the picture. The places
// come from a model and are never trusted: each case here is a rectangle the model may give.
import { describe, expect, test } from 'vitest';
import { type ExpenseSnapshot, type FieldSource, expensePlaces } from './index.ts';

const T20 = { id: 't-20', code: 'expense_standard_20', title: '20%', rateBp: 2000, requiresProtocol117: false, validFrom: '2025-01-01', validTo: null };

// „Под липите“: the number has a smudged digit, so the scan left it empty with a note; the rest was read.
function snapshotOf(fieldSources: Record<string, FieldSource>, rest: Partial<ExpenseSnapshot> = {}): ExpenseSnapshot {
  return {
    status: 'awaiting_confirmation',
    everConfirmed: false,
    comparing: false,
    otherCompanies: [],
    fields: {
      kind: 'invoice',
      supplierName: 'Под липите ООД',
      supplierEik: null,
      supplierVatNumber: null,
      supplierCountry: 'BG',
      supplierIban: null,
      supplierStreet: null,
      supplierStreetNumber: null,
      supplierCity: null,
      supplierPostalCode: null,
      supplierRegion: null,
      recipientName: null,
      recipientEik: null,
      recipientVatNumber: null,
      number: '0000002318',
      issueDate: '2026-12-10',
      taxEventDate: '2026-12-10',
      receivedDate: '2026-12-17',
      dueDate: null,
      description: 'Ресторант',
      correctedNumber: null,
      correctedIssueDate: null,
      currency: 'EUR',
      lines: [{ treatmentId: 't-20', netCents: 4000, vatCents: 800 }],
      grossCents: 4800,
    },
    scanNotes: [],
    fieldSources,
    dismissed: [],
    treatments: [T20],
    company: { name: 'Фючър Екс ЕООД', eik: '206450255', vatNumber: 'BG206450255' },
    supplierCheck: null,
    counterparty: null,
    duplicates: [],
    rate: null,
    today: '2026-12-17',
    ...rest,
  };
}

// A sheet A4 as the scan gets it, and a second page of the same size.
const PAGES = [
  { pageNumber: 1, width: 1624, height: 2296 },
  { pageNumber: 2, width: 1624, height: 2296 },
];
const SMUDGED = { field: 'number', severity: 'warning', text: 'Една цифра е размазана на снимката' } as const;
const box = (page: number, x: number, y: number, width: number, height: number) => ({ page, x, y, width, height });

describe('the places of the fields of an expense on its pages', () => {
  test('a flagged field with a place carries what the AI read and how strong its flag is; a field with nothing flagged only its place', () => {
    const snapshot = snapshotOf(
      { number: { scanned: '0000002318', box: box(1, 900, 120, 240, 36) }, gross: { scanned: '48,00', box: box(2, 1200, 1800, 160, 40) } },
      { scanNotes: [SMUDGED] },
    );
    expect(expensePlaces(snapshot, PAGES)).toEqual([
      { field: 'number', page: 1, x: 900, y: 120, width: 240, height: 36, read: '0000002318', severity: 'warning' },
      { field: 'gross', page: 2, x: 1200, y: 1800, width: 160, height: 40, read: '48,00', severity: null },
    ]);
  });

  test('a field the scan could not read has a place and nothing read', () => {
    const snapshot = snapshotOf({ number: { scanned: null, box: box(1, 900, 120, 240, 36) } }, { fields: { ...snapshotOf({}).fields, number: null }, scanNotes: [SMUDGED] });
    // The missing number is an error of the code too: the stronger of the two is the tone of the label.
    expect(expensePlaces(snapshot, PAGES)).toEqual([{ field: 'number', page: 1, x: 900, y: 120, width: 240, height: 36, read: null, severity: 'error' }]);
  });

  test('a field a person changed keeps its place and loses its label', () => {
    const snapshot = snapshotOf({ number: { scanned: '0000002318', box: box(1, 900, 120, 240, 36), changed: true } }, { fields: { ...snapshotOf({}).fields, number: null } });
    expect(expensePlaces(snapshot, PAGES)).toEqual([{ field: 'number', page: 1, x: 900, y: 120, width: 240, height: 36, read: '0000002318', severity: null }]);
  });

  test('a changed line by rate has no place: a line added or removed moves the others', () => {
    const snapshot = snapshotOf({ 'line-0-net': { scanned: '40,00', box: box(1, 1200, 1500, 160, 40), changed: true }, 'line-0-vat': { scanned: '8,00', box: box(1, 1200, 1560, 160, 40) } });
    expect(expensePlaces(snapshot, PAGES).map((place) => place.field)).toEqual(['line-0-vat']);
  });

  test('a place that runs out of the page is cut to the page', () => {
    const snapshot = snapshotOf({ number: { scanned: '1', box: box(1, -40, 2250.6, 300, 200) }, gross: { scanned: '2', box: box(1, 1500, 100, 400, 30) } });
    expect(expensePlaces(snapshot, PAGES).map(({ field, x, y, width, height }) => [field, x, y, width, height])).toEqual([
      ['gross', 1500, 100, 124, 30],
      ['number', 0, 2251, 260, 45],
    ]);
  });

  test('a place given from its far corner is the same rectangle', () => {
    const snapshot = snapshotOf({ number: { scanned: '1', box: box(1, 1140, 156, -240, -36) } });
    expect(expensePlaces(snapshot, PAGES).map(({ x, y, width, height }) => [x, y, width, height])).toEqual([[900, 120, 240, 36]]);
  });

  test('a place that cannot be shown is no place: off the page, without a size, not a number, on a page the expense does not have', () => {
    const snapshot = snapshotOf({
      number: { scanned: '1', box: box(1, 5000, 100, 200, 30) },
      gross: { scanned: '2', box: box(1, 300, 300, 0, 0) },
      issueDate: { scanned: '3', box: box(1, Number.NaN, 100, 200, 30) },
      supplierName: { scanned: '4', box: box(3, 100, 100, 200, 30) },
      description: { scanned: '5', box: box(0, 100, 100, 200, 30) },
      supplierEik: { scanned: '6', box: null },
      currency: { scanned: '7' },
    });
    expect(expensePlaces(snapshot, PAGES)).toEqual([]);
  });

  test('an expense of the second page of a file has places only on its own page', () => {
    const snapshot = snapshotOf({ number: { scanned: '1', box: box(1, 900, 120, 240, 36) }, gross: { scanned: '2', box: box(2, 1200, 1800, 160, 40) } });
    expect(expensePlaces(snapshot, PAGES.slice(1)).map((place) => place.field)).toEqual(['gross']);
  });

  test('an expense that no longer awaits a confirmation has places and no labels', () => {
    const snapshot = snapshotOf({ number: { scanned: null, box: box(1, 900, 120, 240, 36) } }, { status: 'confirmed', scanNotes: [SMUDGED] });
    expect(expensePlaces(snapshot, PAGES).map((place) => place.severity)).toEqual([null]);
  });

  test('while the scan runs again, the places of the scan before it are not shown', () => {
    const snapshot = snapshotOf({ number: { scanned: '1', box: box(1, 900, 120, 240, 36) } }, { status: 'scanning' });
    expect(expensePlaces(snapshot, PAGES)).toEqual([]);
  });

  test('an expense filled by hand has no places', () => {
    expect(expensePlaces(snapshotOf({}), PAGES)).toEqual([]);
  });
});
