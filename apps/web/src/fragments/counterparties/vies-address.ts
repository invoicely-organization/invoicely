/** The address fields of a counterparty that VIES fills in. */
export interface AddressParts {
  readonly street: string;
  readonly streetNumber: string;
  readonly city: string;
  readonly postalCode: string;
}

// What VIES says when it has no address.
const NO_ADDRESS = '---';
// The end of the line VIES gives for a Bulgarian company: „обл.БУРГАС, гр.БУРГАС 8000“ (the region, the town or the
// village, the postal code of 4 digits). A town is written without its „гр.“, a village keeps its „с.“.
const PLACE = /^(?<address>.*?)\s*(?:обл\.[^,]*,\s*)?(?:гр\.\s*(?<town>.+?)|(?<village>с\.\s*.+?))\s+(?<postalCode>\d{4})$/u;

// The one line of the address VIES gives for a Bulgarian company, split into the fields of „Нов контрагент“ (INV-227
// К13): „Марагидик  №19 ет.2 ап.офис 1 обл.БУРГАС, гр.БУРГАС 8000“ is the street before „№“, the number after it up to
// „обл.“, the town and the postal code; the region does not go in. The text stays as VIES gives it, its spaces joined.
// An address without „№“ is all street; a line of another shape goes whole into the street, so nothing is lost and the
// user splits it by hand. Null when VIES has no address.
export function addressPartsOf(line: string): AddressParts | null {
  const text = line.replace(/\s+/gu, ' ').trim();
  if (text === '' || text === NO_ADDRESS) return null;
  const place = PLACE.exec(text)?.groups;
  if (place === undefined) return { street: text, streetNumber: '', city: '', postalCode: '' };
  const address = place['address'] ?? '';
  const sign = address.indexOf('№');
  return {
    street: sign < 0 ? address : address.slice(0, sign).trim(),
    streetNumber: sign < 0 ? '' : address.slice(sign + 1).trim(),
    city: place['town'] ?? place['village'] ?? '',
    postalCode: place['postalCode'] ?? '',
  };
}
