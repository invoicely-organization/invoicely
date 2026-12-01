// INV-207 К1: the review warning on apps/web/src/shared/components/file-viewer-source.ts:22 (PR #42, INV-105) no longer
// holds. The `fetch` there is outside shared/api on purpose; the comment right above it must say explicitly that this is
// the only allowed network exception in apps/web: the bytes of a file by a signed URL (ADR-013 т. 7), so that nobody
// rewrites it through Orval. When the ESLint rule "network only through shared/api" arrives, this file is excluded by
// name.
//
// What this test assumes (say so in the PR if it differs, and the test author decides):
// - the file keeps one `fetch(` call, and the comment that explains it is the block of `//` lines (or a `/* */` block)
//   directly above the line of that call; the line numbers may move.
// - the comment is in English (repo rule: code and comments in English); the Bulgarian words of the task are accepted
//   too.
// The sources are read as text through Vite's `?raw` (apps/web has no Node types).
import { describe, expect, test } from 'vitest';
import eslintConfig from '../../../../../eslint.config.mjs?raw';
import source from './file-viewer-source.ts?raw';

const FILE = 'apps/web/src/shared/components/file-viewer-source.ts';

// The comment lines directly above the first line that calls fetch(.
function commentAboveFetch(text: string): string {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => /\bfetch\(/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line));
  if (at < 0) return '';
  const block: string[] = [];
  for (let i = at - 1; i >= 0; i -= 1) {
    const line = (lines[i] ?? '').trim();
    if (line.startsWith('//') || line.startsWith('*') || line.startsWith('/*') || line.endsWith('*/')) {
      block.unshift(line);
    } else {
      break;
    }
  }
  return block.join(' ').replace(/\s+/g, ' ');
}

describe('К1: the fetch in file-viewer-source.ts is marked as the only allowed network exception in apps/web', () => {
  const comment = commentAboveFetch(source);

  test('К1: the file still calls fetch, with a comment directly above the call', () => {
    // К1: "file-viewer-source.ts:22 ... Тук `fetch` се вика извън `shared/api`"; the fix changes the comment, not the
    // download (Orval "не работи за подписан адрес към Storage").
    expect(source).toMatch(/\bfetch\(/);
    expect(comment).not.toBe('');
  });

  test('К1: the comment says it is the only allowed exception for network in apps/web', () => {
    // К1 Fix: "коментарът на ред 21 да казва изрично, че това е единственото позволено изключение"
    expect(comment).toMatch(/\bonly\b[^.]*\b(allowed|permitted)\b[^.]*\bexception\b|единственото позволено изключение/i);
    // К1: "единственото позволено изключение за мрежа в `apps/web`"
    expect(comment).toMatch(/apps\/web/);
    // К1: the exception is to the rule "Мрежа само през shared/api"
    expect(comment).toMatch(/shared\/api/);
  });

  test('К1: the comment names the exception: the bytes of a file by a signed URL (ADR-013 т. 7)', () => {
    // К1 Fix: "байтовете на файл по подписан адрес (ADR-013 т. 7)"
    expect(comment).toMatch(/signed|подписан/i);
    expect(comment).toMatch(/\bbytes\b|байтове/i);
    expect(comment).toMatch(/ADR-013[^0-9]{1,12}7\b/);
  });

  test('К1: if ESLint restricts fetch in apps/web, file-viewer-source.ts is excluded by name', () => {
    // К1 Fix: "Когато правилото влезе в ESLint, файлът да се изключи по име." Until the rule "Мрежа само през
    // shared/api" exists, there is nothing to exclude; once eslint.config.mjs restricts fetch, it names this file.
    const restrictsFetch = /['"]fetch['"]|name\s*=\s*['"]?fetch|\bfetch\b[^\n]*shared\/api/.test(eslintConfig);
    if (restrictsFetch) {
      expect(eslintConfig).toContain(FILE);
    } else {
      expect(eslintConfig).not.toMatch(/['"]fetch['"]/);
    }
  });
});
