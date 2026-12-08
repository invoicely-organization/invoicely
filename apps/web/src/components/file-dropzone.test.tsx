// @vitest-environment jsdom
// INV-105 К8, К9: FileDropzone takes files (dropped or chosen) and gives the screen, for every file, "accepted" or
// "rejected" with the reason; it uploads nothing itself. The defaults: PDF, JPG and PNG, up to 20 MB, up to 50 at once.
// The browser parts (the phone at 375 px, К10; the keyboard and axe, К11) are in e2e/file-components-browser.test.mjs.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/components/index.ts exports `FileDropzone` and the type `FileDropzoneResult`.
// - Props: `onFiles(results: readonly FileDropzoneResult[]): void`, called once for each drop or choice, with one result
//   per file in the order of the files; `accept?: readonly string[]` (MIME types; default application/pdf, image/jpeg,
//   image/png), `maxSizeBytes?: number` (default 20 MB), `maxFiles?: number` (default 50), `disabled?: boolean`.
// - `FileDropzoneResult` is `{ file: File; accepted: true } | { file: File; accepted: false; reason: string }`; `reason` is
//   the text the task gives.
// - Dropping: a drop on the text „Пусни файлове тук или избери от компютъра“ (or any element of the field; the event
//   bubbles) is a drop on the field.
// - Choosing: the field has an input of type "file" (the one without `capture`, when there are two) whose change event is
//   the choice of the button „Избери файлове“.
// - 51 files: no file is accepted; the reason „Най-много 50 файла наведнъж“ is in the results or shown in the field.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FileDropzone } from './file-dropzone';
import type { FileDropzoneResult } from './file-dropzone-check';

afterEach(cleanup);

// The texts of "Какво правим" (FileDropzone, „Текст“) and of the refusals.
const T = {
  prompt: 'Пусни файлове тук или избери от компютъра', // "Какво правим": „Текст“
  choose: 'Избери файлове', // "Какво правим": „Как се избира“
  format: 'Форматът не се поддържа. Качи PDF, JPG или PNG.', // К8
  tooLarge: 'Файлът е над 20 MB.', // К9
  empty: 'Файлът е празен.', // К9
  tooMany: 'Най-много 50 файла наведнъж', // К9
};

// Small made-up files, built in the test ("Готово е": „малки измислени файлове, направени в самия тест“).
const PDF_HEAD = '%PDF-1.4\n%made up for INV-105\n';
const pdf = (name: string) => new File([PDF_HEAD], name, { type: 'application/pdf' });
const png = (name: string) => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], name, { type: 'image/png' });
const jpg = (name: string) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], name, { type: 'image/jpeg' });

function setup() {
  const onFiles = vi.fn<(results: readonly FileDropzoneResult[]) => void>();
  const view = render(<FileDropzone onFiles={onFiles} />);
  const results = (): FileDropzoneResult[] => onFiles.mock.calls.flatMap((c) => [...c[0]]);
  return { onFiles, results, container: view.container };
}

async function drop(files: File[]) {
  const target = screen.getByText(T.prompt);
  const dataTransfer = { files, items: files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f })), types: ['Files'] };
  await act(async () => {
    fireEvent.dragEnter(target, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
  });
}

async function choose(container: HTMLElement, files: File[]) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]:not([capture])') ?? container.querySelector<HTMLInputElement>('input[type="file"]');
  expect(input, 'FileDropzone has no input[type="file"]').not.toBeNull();
  if (input === null) return;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
}

const summary = (r: FileDropzoneResult) => (r.accepted ? `${r.file.name}: accepted` : `${r.file.name}: ${r.reason}`);

describe('FileDropzone', () => {
  test('shows „Пусни файлове тук или избери от компютъра“ and the button „Избери файлове“', () => {
    setup();
    expect(screen.getByText(T.prompt)).toBeTruthy(); // "Какво правим": „Текст“
    expect(screen.getByRole('button', { name: T.choose })).toBeTruthy(); // "Какво правим": бутон „Избери файлове“
  });

  test('К8: a dropped PDF and belezhka.txt: the PDF is accepted, the text file gets „Форматът не се поддържа. Качи PDF, JPG или PNG.“', async () => {
    const { onFiles, results } = setup();
    const txt = new File(['Бележка към фактура 0000000417'], 'belezhka.txt', { type: 'text/plain' });
    await drop([pdf('faktura-telekom.pdf'), txt]);
    expect(onFiles).toHaveBeenCalled();
    expect(results().map(summary)).toEqual([
      'faktura-telekom.pdf: accepted', // К8: PDF-ът е приет
      `belezhka.txt: ${T.format}`, // К8: „Форматът не се поддържа. Качи PDF, JPG или PNG.“
    ]);
  });

  test('К8: the same two files chosen with „Избери файлове“ give the same results', async () => {
    const { results, container } = setup();
    const txt = new File(['Бележка към фактура 0000000417'], 'belezhka.txt', { type: 'text/plain' });
    await choose(container, [pdf('faktura-telekom.pdf'), txt]);
    expect(results().map(summary)).toEqual(['faktura-telekom.pdf: accepted', `belezhka.txt: ${T.format}`]); // К8
  });

  test('К8: by default a JPG and a PNG are accepted too (PDF, JPG, PNG)', async () => {
    const { results } = setup();
    await drop([jpg('kasov-bon.jpg'), png('kasov-bon.png')]);
    expect(results().map(summary)).toEqual(['kasov-bon.jpg: accepted', 'kasov-bon.png: accepted']); // "Какво правим": „по подразбиране PDF, JPG, PNG“
  });

  test('К9: a file of 21 MB gets „Файлът е над 20 MB.“', async () => {
    const { results, container } = setup();
    const big = new File([new Uint8Array(21 * 1024 * 1024)], 'izvlechenie-oktomvri.pdf', { type: 'application/pdf' }); // К9: 21 MB
    await choose(container, [big]);
    expect(results().map(summary)).toEqual([`izvlechenie-oktomvri.pdf: ${T.tooLarge}`]); // К9: „Файлът е над 20 MB.“
  });

  test('К9: an empty file (0 bytes) gets „Файлът е празен.“', async () => {
    const { results, container } = setup();
    const empty = new File([], 'faktura-0000000418.pdf', { type: 'application/pdf' }); // К9: 0 байта
    await choose(container, [empty]);
    expect(results().map(summary)).toEqual([`faktura-0000000418.pdf: ${T.empty}`]); // К9: „Файлът е празен.“
  });

  test('К9: 51 files at once: none is accepted and the answer is „Най-много 50 файла наведнъж“', async () => {
    const { results, container } = setup();
    const files = Array.from({ length: 51 }, (_, i) => pdf(`faktura-${String(417 + i).padStart(10, '0')}.pdf`)); // К9: 51 файла
    await choose(container, files);
    expect(results().filter((r) => r.accepted)).toEqual([]); // К9: „при 51 никой не е приет“
    const reasons = results().flatMap((r) => (r.accepted ? [] : [r.reason]));
    const shown = container.textContent ?? '';
    expect(reasons.includes(T.tooMany) || shown.includes(T.tooMany), `„${T.tooMany}“ is neither a reason nor shown`).toBe(true); // К9
  });

  test('К9: 50 files at once are all accepted (the limit is 50, not 49)', async () => {
    const { results, container } = setup();
    const files = Array.from({ length: 50 }, (_, i) => pdf(`faktura-${String(417 + i).padStart(10, '0')}.pdf`)); // "Какво правим": „до 50 наведнъж“
    await choose(container, files);
    expect(results().filter((r) => r.accepted)).toHaveLength(50);
  });
});
