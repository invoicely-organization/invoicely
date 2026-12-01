// The countries of the contract (INV-132): a country is its ISO 3166-1 alpha-2 code ("BG"; ADR-003 §3 "country (ISO
// код)"); the member states of the EU decide the type of a counterparty and the prefix of its VAT number.

// The 27 member states of the EU in the protocol order, with the short name in Bulgarian and the prefix of the VAT
// number. Source: Междуинституционално ръководство за изготвяне на публикациите, 7.1.1 „Наименования и съкращения,
// които следва да бъдат използвани“, https://style-guide.europa.eu/bg/content/-/isg/topic?identifier=7.1.1-designations-and-abbreviations,
// read on 01.12.2026: the code is the ISO code, except Greece, for which EL is used (the ISO code is GR). The VAT number
// of a Greek company starts with EL (INV-132 "Полетата": "за Гърция EL").
export const EU_COUNTRIES = [
  { code: 'BE', vatPrefix: 'BE', name: 'Белгия' },
  { code: 'BG', vatPrefix: 'BG', name: 'България' },
  { code: 'CZ', vatPrefix: 'CZ', name: 'Чехия' },
  { code: 'DK', vatPrefix: 'DK', name: 'Дания' },
  { code: 'DE', vatPrefix: 'DE', name: 'Германия' },
  { code: 'EE', vatPrefix: 'EE', name: 'Естония' },
  { code: 'IE', vatPrefix: 'IE', name: 'Ирландия' },
  { code: 'GR', vatPrefix: 'EL', name: 'Гърция' },
  { code: 'ES', vatPrefix: 'ES', name: 'Испания' },
  { code: 'FR', vatPrefix: 'FR', name: 'Франция' },
  { code: 'HR', vatPrefix: 'HR', name: 'Хърватия' },
  { code: 'IT', vatPrefix: 'IT', name: 'Италия' },
  { code: 'CY', vatPrefix: 'CY', name: 'Кипър' },
  { code: 'LV', vatPrefix: 'LV', name: 'Латвия' },
  { code: 'LT', vatPrefix: 'LT', name: 'Литва' },
  { code: 'LU', vatPrefix: 'LU', name: 'Люксембург' },
  { code: 'HU', vatPrefix: 'HU', name: 'Унгария' },
  { code: 'MT', vatPrefix: 'MT', name: 'Малта' },
  { code: 'NL', vatPrefix: 'NL', name: 'Нидерландия' },
  { code: 'AT', vatPrefix: 'AT', name: 'Австрия' },
  { code: 'PL', vatPrefix: 'PL', name: 'Полша' },
  { code: 'PT', vatPrefix: 'PT', name: 'Португалия' },
  { code: 'RO', vatPrefix: 'RO', name: 'Румъния' },
  { code: 'SI', vatPrefix: 'SI', name: 'Словения' },
  { code: 'SK', vatPrefix: 'SK', name: 'Словакия' },
  { code: 'FI', vatPrefix: 'FI', name: 'Финландия' },
  { code: 'SE', vatPrefix: 'SE', name: 'Швеция' },
] as const;
export type EuCountry = (typeof EU_COUNTRIES)[number];
export type EuCountryCode = EuCountry['code'];

// Bulgaria, the country of every Bulgarian company (INV-132 "Полетата": "bg_company е винаги BG").
export const HOME_COUNTRY = 'BG';

// A country code: two capital letters (ISO 3166-1 alpha-2).
export const COUNTRY_CODE = /^[A-Z]{2}$/;

// The Bulgarian postal code: 4 digits (INV-82, the address of a company; INV-132, of a counterparty).
export const BG_POSTAL_CODE = /^\d{4}$/;
export const BG_POSTAL_CODE_MESSAGE = 'Пощенският код е 4 цифри';

// Whether `country` is a member state of the EU (BG included).
export function isEuCountry(country: string): country is EuCountryCode {
  return EU_COUNTRIES.some((c) => c.code === country);
}

// The prefix of the VAT number of a member state (EL for GR); null outside the EU.
export function vatPrefixOf(country: string): string | null {
  return EU_COUNTRIES.find((c) => c.code === country)?.vatPrefix ?? null;
}
