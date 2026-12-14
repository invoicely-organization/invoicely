// The Bulgarian letters in Latin letters by Закон за транслитерацията (lex.bg, https://www.lex.bg/laws/ldoc/2135623667,
// read on 01.12.2026): чл. 4 the letters, чл. 5, ал. 1 the combinations (дж, дз, ьо, йо are the letters one by one),
// чл. 5, ал. 2 "ия" at the end of a word is "ia". A search uses it to find a Latin name by a Cyrillic query ("кун" finds
// "Kunde GmbH", INV-138 К13).

// чл. 4: the small letters; a capital gives the same letters with the first one a capital (Ж is Zh).
const LATIN: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ъ: 'a',
  ь: 'y',
  ю: 'yu',
  я: 'ya',
};

function letter(char: string): string {
  const lower = char.toLocaleLowerCase('bg');
  const latin = LATIN[lower];
  if (latin === undefined) return char;
  return char === lower ? latin : `${latin.charAt(0).toUpperCase()}${latin.slice(1)}`;
}

// The text in Latin letters: "Клиент" is "Klient", "България" is "Balgaria"; what is not a Bulgarian letter stays.
export function latinOf(text: string): string {
  // чл. 5, ал. 2: "ия" at the end of a word is "ia" (the "я" there is "a", not "ya").
  const endings = text.replace(/([иИ])([яЯ])(?!\p{L})/gu, (_m, i: string, ya: string) =>
    `${i === 'И' ? 'I' : 'i'}${ya === 'Я' ? 'A' : 'a'}`,
  );
  return [...endings].map(letter).join('');
}

// The text in small Latin letters: "ДСВ Технолоджис" is "dsv tehnolodzhis". The SQL function app.latin_lower of
// the initial migration gives the same, so the api and the mocks find a Cyrillic name by a Latin search alike (INV-227 К3).
export function latinLowerOf(text: string): string {
  return latinOf(text.toLocaleLowerCase('bg'));
}

// The terms of a search `q` (INV-132 "без значение главни или малки букви"): the text in small letters and its Latin
// transliteration ("кун" finds "Kunde GmbH", INV-138 К13). Empty for an empty `q`.
export function searchTermsOf(q: string): string[] {
  const text = q.trim().toLocaleLowerCase('bg');
  if (text === '') return [];
  const latin = latinOf(text);
  return latin === text ? [text] : [text, latin];
}

// Whether one of `values` contains one of the terms of `q` (`searchTermsOf`), in small letters: the rule of a list
// with a search, the same as its query in the api (`counterpartyMatches`, `productMatches`). Everything for an empty `q`.
export function matchesSearch(values: readonly string[], q: string): boolean {
  const terms = searchTermsOf(q);
  return terms.length === 0 || terms.some((term) => values.some((v) => v.toLocaleLowerCase('bg').includes(term)));
}
