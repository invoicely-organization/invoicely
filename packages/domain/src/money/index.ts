// money: the arithmetic on sums (ADR-0006: money is whole euro cents; a quantity and a unit price are decimals with
// up to 4 digits after the point, and the sum of the line in cents leads). Nothing here uses a float: a decimal is read
// from its text into a whole number of ten-thousandths, and every rounding is to the cent with the half away from zero. A sum in another currency becomes euro by the rate of the ECB (eurCentsOf).
export { convertedUnitPrice, crossCentsOf, decimalCents, eurCentsOf, formatCents, formatRateBp, lineNetCents, sumCents, vatCentsOf } from './money.ts';
