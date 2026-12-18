// A quantity and a unit price have up to 4 decimals (numeric(18,4)): each is read as a whole number of
// ten-thousandths.
const DECIMALS = 4;
const SCALE = 10n ** BigInt(DECIMALS);
const DECIMAL = /^(-?)(\d{1,14})(?:\.(\d{1,4}))?$/;
// A rate in basis points: 2000 is 20%.
const BASIS_POINTS = 10_000n;
const CENTS = 100n;

// "33.3333" is 333333n, "-1" is -10000n. A text that is not such a decimal is a mistake of the caller: the schemas of
// the contract let none through.
function scaled(decimal: string): bigint {
  const match = DECIMAL.exec(decimal);
  if (match === null) throw new Error(`Not a decimal number with up to ${DECIMALS} decimals: "${decimal}"`);
  const [, sign = '', whole = '0', fraction = ''] = match;
  const value = BigInt(whole) * SCALE + BigInt(fraction.padEnd(DECIMALS, '0'));
  return sign === '-' ? -value : value;
}

// `numerator / denominator` to a whole number, the half away from zero: 0.5 is 1 and -0.5 is -1.
function divideRounded(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const magnitude = negative ? -numerator : numerator;
  const rounded = (magnitude * 2n + denominator) / (denominator * 2n);
  return negative ? -rounded : rounded;
}

function cents(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error('The sum is larger than a whole number of cents can hold');
  return result;
}

// The value of a line without VAT in cents: the quantity times the price of a unit, to the cent. "3" × "33.3333" is
// 99.9999 €, so 10000.
export function lineNetCents(quantity: string, unitPrice: string): number {
  // Two numbers of ten-thousandths multiplied are hundred-millionths of a euro; a cent is a million of them.
  return cents(divideRounded(scaled(quantity) * scaled(unitPrice) * CENTS, SCALE * SCALE));
}

// The VAT of a value in cents at a rate in basis points, to the cent: 10050 at 900 is 904.5, so 905. A supply without
// a rate (null) has no VAT.
export function vatCentsOf(netCents: number, rateBp: number | null): number {
  if (rateBp === null) return 0;
  return cents(divideRounded(BigInt(netCents) * BigInt(rateBp), BASIS_POINTS));
}

// A rate of exchange as the ECB publishes it: units of the currency for one euro, a decimal with a point and up to 6
// digits after it ("1.0733", numeric(18,6) in the database).
const RATE = /^(\d{1,12})(?:\.(\d{1,6}))?$/;
const RATE_SCALE = 1_000_000n;

// A sum in cents of another currency in euro cents, to the cent: the sum divided by the rate. 2 800,00 USD at 1.0733
// USD for a euro are 2 608,7767… €, so 260878. A rate that is not such a decimal, or is zero, is a mistake of the
// caller.
export function eurCentsOf(amountCents: number, rate: string): number {
  const millionths = rateMillionths(rate);
  if (!Number.isSafeInteger(amountCents)) throw new Error(`Not a whole number of cents: ${amountCents}`);
  return cents(divideRounded(BigInt(amountCents) * RATE_SCALE, millionths));
}

// A sum in cents of one currency in cents of another, to the cent, through the euro by the rates of both (units of each
// for one euro): the sum divided by the rate of its currency and times the rate of the other, rounded once. The way the
// lev value of a foreign currency was made before the euro (ЗДДС чл. 26, ал. 6 until 31.12.2025: conversion between
// currencies other than the euro goes through the rate of each to the euro): 240,00 USD at 1.1753 are 399,39 лв.
export function crossCentsOf(amountCents: number, fromRate: string, toRate: string): number {
  if (!Number.isSafeInteger(amountCents)) throw new Error(`Not a whole number of cents: ${amountCents}`);
  return cents(divideRounded(BigInt(amountCents) * rateMillionths(toRate), rateMillionths(fromRate)));
}

// The millionths of a rate of exchange (`RATE`); a rate that is not such a decimal, or is zero, is a mistake of the
// caller.
function rateMillionths(rate: string): bigint {
  const match = RATE.exec(rate);
  const [, whole = '0', fraction = ''] = match ?? [];
  const millionths = BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(6, '0'));
  if (match === null || millionths === 0n) throw new Error(`Not a rate of exchange: "${rate}"`);
  return millionths;
}

// A price of a unit in one currency in another, by the rates of the ECB of both (units of the currency for one euro;
// null for the euro, whose rate is 1): through the euro, as the ECB publishes no other pair. It keeps the decimals of
// the price, at least two and at most four (numeric(18,4)), with the half away from zero: 50 GBP at 0.8452 GBP for a
// euro are 59,1576… €, so "59.16"; 0.0125 GBP are "0.0148" €.
export function convertedUnitPrice(price: string, fromRate: string | null, toRate: string | null): string {
  const decimals = Math.max(2, (price.split('.')[1] ?? '').length);
  const from = fromRate === null ? RATE_SCALE : rateMillionths(fromRate);
  const to = toRate === null ? RATE_SCALE : rateMillionths(toRate);
  const units = 10n ** BigInt(decimals);
  const value = divideRounded(scaled(price) * to * units, SCALE * from);
  const digits = value.toString().padStart(decimals + 1, '0');
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

// The sum of whole cents.
export function sumCents(values: readonly number[]): number {
  let total = 0n;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new Error(`Not a whole number of cents: ${value}`);
    total += BigInt(value);
  }
  return cents(total);
}

// A sum in cents as a decimal with a point and two digits after it, as a file carries it: 297 is "2.97", -905 is
// "-9.05".
export function decimalCents(value: number): string {
  if (!Number.isSafeInteger(value)) throw new Error(`Not a whole number of cents: ${value}`);
  const digits = String(Math.abs(value)).padStart(3, '0');
  return `${value < 0 ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

// A sum in cents as a document prints it: 144000 is "1 440,00", -905 is "-9,05". The sign of the currency is the
// caller's.
export function formatCents(value: number): string {
  const [units = '', fraction = ''] = decimalCents(value).split('.');
  return `${units.replace(/\B(?=(\d{3})+$)/g, ' ')},${fraction}`;
}

// A rate in basis points as a document and a screen print it: 2000 is "20%", 950 is "9,5%".
export function formatRateBp(rateBp: number): string {
  if (!Number.isSafeInteger(rateBp) || rateBp < 0) throw new Error(`Not a rate in basis points: ${rateBp}`);
  const hundredths = rateBp % 100;
  const fraction = hundredths === 0 ? '' : `,${String(hundredths).padStart(2, '0').replace(/0$/, '')}`;
  return `${Math.trunc(rateBp / 100)}${fraction}%`;
}
