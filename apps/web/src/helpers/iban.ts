// How an IBAN is shown (INV-92 К20, К10, К21). The api keeps it without spaces and in capitals.

/** In groups of four: „BG21 STSA 9300 0012 3456 78“ (К20). */
export function groupedIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

/** The first two groups and the last four characters: „BG21 STSA …5678“ (К10, К21). */
export function shortIban(iban: string): string {
  return `${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)}`;
}
