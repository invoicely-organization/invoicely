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
