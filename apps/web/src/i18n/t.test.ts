// INV-220 К16, К17: the texts of the app are the keys of bg.json, read through t().
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import bg from './bg.json';
import { t } from './t';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'generated' ? [] : sources(p);
    return /\.(ts|tsx)$/.test(name) && !/\.(test|stories)\.tsx?$/.test(name) ? [p] : [];
  });
}

describe('bg.json', () => {
  test('К16: a key that is not in bg.json does not pass pnpm typecheck', () => {
    // @ts-expect-error К16: without the error on this line the typecheck is red, which is what the criterion asks.
    const text: string = t('няма.такъв.ключ');
    expect(text).toBe('няма.такъв.ключ');
  });

  test('К16: bg.json has no key that nobody uses', () => {
    const code = sources(src).map((f) => readFileSync(f, 'utf8')).join('\n');
    // A key is used when it is written whole in quotes, or when a template starts with its part before the variable:
    // t(`dashboard.state.${state}`) uses every key that starts with "dashboard.state.".
    const prefixes = [...code.matchAll(/`([A-Za-z0-9.]+\.)\$\{/g)].map((m) => m[1] ?? '');
    const unused = Object.keys(bg).filter(
      (key) => !code.includes(`'${key}'`) && !code.includes(`"${key}"`) && !prefixes.some((p) => key.startsWith(p)),
    );
    expect(unused).toEqual([]);
  });

  test('К16: bg.json is flat: every value is a text or the two forms of a count', () => {
    const wrong = Object.entries(bg).filter(([, value]) => {
      if (typeof value === 'string') return false;
      const forms = Object.keys(value).sort().join(',');
      return forms !== 'one,other' || !Object.values(value).every((v) => typeof v === 'string' && v.includes('{n}'));
    });
    expect(wrong.map(([key]) => key)).toEqual([]);
  });

  test('К17: a text with a count takes its form from bg.json (one, other) and reads as before', () => {
    expect(bg['dashboard.documents']).toEqual({ one: '{n} документ за преглед', other: '{n} документа за преглед' });
    expect(t('dashboard.documents', { n: 1 })).toBe('1 документ за преглед');
    expect(t('dashboard.documents', { n: 3 })).toBe('3 документа за преглед');
    expect(t('dashboard.documents', { n: 0 })).toBe('0 документа за преглед');
    expect(t('dashboard.weekCount', { n: 1 })).toBe('1 срок');
    expect(t('dashboard.weekCount', { n: 21 })).toBe('21 срока'); // as before: only 1 takes the first form
    expect(t('dashboard.blocking', { n: 1 })).toBe('1 блокираща находка');
    expect(t('dashboard.blocking', { n: 2 })).toBe('2 блокиращи находки');
  });

  test('a text with a place takes the value given for it', () => {
    expect(t('dashboard.eik', { eik: '203456783' })).toBe('ЕИК 203456783');
  });
});
