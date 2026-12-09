// money: the arithmetic on sums (ADR-003 §1: money is whole euro cents; a quantity and a unit price are decimals with
// up to 4 digits after the point, and the sum of the line in cents leads). Nothing here uses a float: a decimal is read
// from its text into a whole number of ten-thousandths, and every rounding is to the cent with the half away from zero.
export { formatCents, formatRateBp, lineNetCents, sumCents, vatCentsOf } from './money.ts';
