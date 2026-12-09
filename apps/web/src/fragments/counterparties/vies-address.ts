/** The address fields of a counterparty that VIES fills in. */
export interface AddressParts {
  readonly street: string;
  readonly streetNumber: string;
  readonly city: string;
  readonly postalCode: string;
}

// „1000 София“ or „София 1000“: the Bulgarian postal code has 4 digits.
const CITY_WITH_CODE = [/^(?<postalCode>\d{4})\s+(?<city>.+)$/u, /^(?<city>.+?)\s+(?<postalCode>\d{4})$/u];
// „ул. Тестова 5“, „ул. Тестова № 5“, „бул. Витоша No 12А“: the number is the last word.
const STREET_WITH_NUMBER = /^(?<street>.+?)\s+(?:(?:№|No\.?)\s*)?(?<streetNumber>\d+[\p{L}]?)$/u;

// The one line of an address VIES gives for a Bulgarian company („ул. Тестова 5, 1000 София“), split into the fields
// of „Нов контрагент“ (INV-226 К3): the street with its number, then the postal code with the city. VIES has no fixed
// form for it, so a line that is not of this shape gives null and the fields are typed by hand under the line.
export function addressPartsOf(line: string): AddressParts | null {
  const parts = line.split(',').map((part) => part.trim()).filter((part) => part !== '');
  if (parts.length !== 2) return null;
  const [streetPart = '', cityPart = ''] = parts;
  const street = STREET_WITH_NUMBER.exec(streetPart)?.groups;
  const city = CITY_WITH_CODE.map((pattern) => pattern.exec(cityPart)?.groups).find((groups) => groups !== undefined);
  if (street === undefined || city === undefined) return null;
  return {
    street: street['street'] ?? '',
    streetNumber: street['streetNumber'] ?? '',
    city: city['city'] ?? '',
    postalCode: city['postalCode'] ?? '',
  };
}
