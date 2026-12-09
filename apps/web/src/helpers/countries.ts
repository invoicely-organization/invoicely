import { EU_COUNTRIES, HOME_COUNTRY, isEuCountry } from '@invoicely/shared';

export interface Country {
  /** ISO 3166-1 alpha-2, as the contract keeps a country ("DE"). */
  readonly code: string;
  /** The name in Bulgarian ("Германия"). */
  readonly name: string;
}

// The officially assigned codes of ISO 3166-1 alpha-2 (https://www.iso.org/obp/ui/#search/code/), and XK, which the EU
// uses for Kosovo. The names of the countries outside the EU come from the browser (CLDR, Bulgarian); the names of the
// member states are those of the contract (`EU_COUNTRIES`).
const ISO_CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
  'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT ' +
  'JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI ' +
  'NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ ' +
  'TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW';

const regionNames = new Intl.DisplayNames('bg', { type: 'region' });

/** "DE" as „Германия“; a code the browser does not know is shown as it is. */
export function countryName(code: string): string {
  const eu = EU_COUNTRIES.find((c) => c.code === code);
  if (eu !== undefined) return eu.name;
  try {
    return regionNames.of(code) ?? code;
  } catch {
    // Intl refuses a text that is not a region code; the list shows what the api gave.
    return code;
  }
}

const byName = (a: Country, b: Country): number => a.name.localeCompare(b.name, 'bg');

/** The member states of the EU without Bulgaria, by name: the countries of „Фирма от ЕС“. */
export const EU_COUNTRIES_ABROAD: readonly Country[] = EU_COUNTRIES.filter((c) => c.code !== HOME_COUNTRY)
  .map(({ code, name }) => ({ code, name }))
  .sort(byName);

/** The countries outside the EU, by name: the countries of „Фирма извън ЕС“. */
export const NON_EU_COUNTRIES: readonly Country[] = ISO_CODES.split(' ')
  .filter((code) => !isEuCountry(code))
  .map((code) => ({ code, name: countryName(code) }))
  .sort(byName);
