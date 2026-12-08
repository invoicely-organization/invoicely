// @vitest-environment jsdom
// INV-105 К2, К6 (the parts jsdom can show): FileViewer without a file says „Няма файл“; with an image it has no page
// buttons. Everything that needs a real browser (pdf.js, the size on the screen, the zoom, the rotation, the download,
// the expired address, the skeleton, the separate chunk of pdf.js) is in e2e/file-components-browser.test.mjs.
//
// Contract this test assumes (say so in the PR if it differs, and the test author decides):
// - apps/web/src/components/index.ts exports `FileViewer` and the type `FileViewerFile`.
// - Props: `file: FileViewerFile | null`, where `FileViewerFile` is `{ name: string; mimeType: string; getUrl: () =>
//   Promise<string> }` (`name` is the name of the download; `getUrl` gives a fresh signed address, ADR-013 т. 7).
// - The buttons are buttons with these accessible names: „По ширина“, „100%“, „По-голямо“, „По-малко“, „Завърти“,
//   „Предишна“, „Следваща“, „Свали оригинала“.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FileViewer } from './file-viewer';
import type { FileViewerFile } from './file-viewer-source';

afterEach(cleanup);

const T = {
  noFile: 'Няма файл', // "Какво правим": „Без файл“; К6
  rotate: 'Завърти', // "Какво правим": „Завъртане“
  previous: 'Предишна', // К1, К2
  next: 'Следваща', // К1, К2
  download: 'Свали оригинала', // К4
};

describe('FileViewer', () => {
  test('К6: without a file it says „Няма файл“ and asks for no address', () => {
    render(<FileViewer file={null} />);
    expect(screen.getByText(T.noFile)).toBeTruthy(); // К6: „Когато файл няма, тогава пише „Няма файл““
  });

  test('К2: with a PNG there are no page buttons and no „Страница … от …“', async () => {
    const getUrl = vi.fn(() => Promise.resolve('https://files.invoicely.test/obj/0193a2c4-7d1e-7a10-9b2f-3c4d5e6f7a90?token=probe105'));
    const file: FileViewerFile = { name: 'kasov-bon.png', mimeType: 'image/png', getUrl };
    render(<FileViewer file={file} />);
    await waitFor(() => expect(getUrl).toHaveBeenCalled());
    await screen.findByRole('button', { name: T.rotate }); // the toolbar of the file is there
    expect(screen.getByRole('button', { name: T.download })).toBeTruthy(); // К4: „Свали оригинала“ is there for an image too
    expect(screen.queryByRole('button', { name: T.previous })).toBeNull(); // К2: „бутони за страници няма“
    expect(screen.queryByRole('button', { name: T.next })).toBeNull(); // К2
    expect(screen.queryByText(/Страница \d+ от \d+/)).toBeNull(); // "Какво правим": „при един лист ги няма“
  });
});
