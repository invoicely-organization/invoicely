// How an IBAN is shown. The api keeps it without spaces and in capitals.

/** In groups of four: „BG21 STSA 9300 0012 3456 78“. */
export function groupedIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

/** The first two groups and the last four characters: „BG21 STSA …5678“, where the full one does not fit. */
export function shortIban(iban: string): string {
  return `${iban.slice(0, 4)} ${iban.slice(4, 8)} …${iban.slice(-4)}`;
}
