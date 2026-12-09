import type { CounterpartyType } from '../../services/counterparties';
import type { VatTreatment } from '../../services/vat-treatments';

/** Who the invoice is for, as far as the VAT of its lines goes (INV-226 К6). */
export type PartyKind = 'domestic' | 'eu_vat' | 'non_eu';

// The treatment a line starts with for a client of the EU with a VAT number and for one outside the EU (ЗДДС чл. 21,
// ал. 2: the place of a service to a business is where the client is). The codes are of the reference table
// `vat_treatments` (INV-119).
const PARTY_TREATMENT: Readonly<Record<Exclude<PartyKind, 'domestic'>, string>> = {
  eu_vat: 'sale_eu_services',
  non_eu: 'sale_non_eu_services',
};
/** The treatment the note under the lines offers for goods sold outside the EU (К6). */
export const EXPORT_GOODS_TREATMENT = 'sale_export_goods';

export function partyKindOf(type: CounterpartyType, vatNumber: string | null): PartyKind {
  if (type === 'non_eu_company') return 'non_eu';
  if (type === 'eu_company' && vatNumber !== null && vatNumber.trim() !== '') return 'eu_vat';
  return 'domestic';
}

/** The treatment a line of an invoice for this client starts with: the first one of the date, unless the client asks for another. */
export function lineTreatmentOf(treatments: readonly VatTreatment[], kind: PartyKind): VatTreatment | undefined {
  const fallback = treatments[0];
  if (kind === 'domestic') return fallback;
  return treatments.find((treatment) => treatment.code === PARTY_TREATMENT[kind]) ?? fallback;
}
