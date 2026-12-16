import { type EikLookup, type VatNumberLookup, isValidEik, vatNumberOf } from '@invoicely/shared';
import { http, HttpResponse } from 'msw';

// The mock of GET /registry/eik/{eik}, for the forms that look up an ЕИК. The api answers this route already, so it is not in enabled.ts: `pnpm dev:mock` asks the
// real api. Made-up ЕИК with the right check digit: 999000113 is found in VIES (Клиент Едно ООД of the data of the
// counterparties), 999000161 is VIES that does not answer, any other valid ЕИК has no data in VIES
// (999000145); a wrong ЕИК is not asked in VIES.

const FOUND: Readonly<Record<string, { name: string; address: string }>> = {
  // The address in the shape the real VIES gives for a Bulgarian company.
  '999000113': { name: 'Клиент Едно ООД', address: 'ул. Тестова  №5 ет.2 обл.СОФИЯ, гр.СОФИЯ 1000' },
};
const UNAVAILABLE = '999000161';

function answer(eik: string): EikLookup {
  if (!isValidEik(eik)) return { eik, valid: false, vatNumber: null, vies: null };
  const found = FOUND[eik];
  if (found !== undefined) return { eik, valid: true, vatNumber: vatNumberOf(eik), vies: { status: 'found', ...found } };
  return { eik, valid: true, vatNumber: null, vies: { status: eik === UNAVAILABLE ? 'unavailable' : 'not_found' } };
}

// GET /registry/vat/{vatNumber}: „DE999000138“ is Kunde GmbH in VIES; any other number of a member state is not found.
function vatAnswer(text: string): VatNumberLookup {
  const vatNumber = text.replace(/\s+/g, '').toUpperCase();
  if (!/^(?!BG)[A-Z]{2}[A-Z0-9]{2,12}$/.test(vatNumber)) return { vatNumber, country: null, vies: null };
  const found = vatNumber === 'DE999000138';
  return { vatNumber, country: vatNumber.slice(0, 2), vies: found ? { status: 'found', name: 'Kunde GmbH', address: 'Musterstraße 1, 10115 Berlin' } : { status: 'not_found' } };
}

export const registryHandlers = [
  http.get('*/api/v1/registry/vat/:vatNumber', ({ params }) => HttpResponse.json(vatAnswer(String(params['vatNumber'])))),
  http.get('*/api/v1/registry/eik/:eik', ({ params }) => HttpResponse.json(answer(String(params['eik']).trim()))),
];
