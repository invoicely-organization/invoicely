import bg from './bg.json';

// The texts of the app (ADR-001 §14): every Bulgarian text a person reads is a key of bg.json, flat, named
// "<тема>.<какво>". A value is a text, with places as {name}, or the two forms of a count: { one, other } with {n}
// ("1 срок", "3 срока": only 1 takes `one`, as the screens have always written it). A key that is not in bg.json does
// not pass the typecheck; a key nobody uses fails i18n/t.test.ts. No library and no second language before v1.
export type TextKey = keyof typeof bg;
export type TextParams = Readonly<Record<string, string | number>>;

type Entry = string | { readonly one: string; readonly other: string };
const entries: Readonly<Record<string, Entry | undefined>> = bg;

export function t(key: TextKey, params: TextParams = {}): string {
  const entry = entries[key];
  if (entry === undefined) return key;
  const text = typeof entry === 'string' ? entry : Number(params.n) === 1 ? entry.one : entry.other;
  return text.replace(/\{(\w+)\}/g, (place, name: string) => (name in params ? String(params[name]) : place));
}
