import { describe, expect, it } from 'vitest';
import { ApiError } from '../../helpers/api-error';
import { uploadExpenses } from './upload-expenses';

const pdf = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });
const ID = '0193a2c4-5e6f-7a1b-8c9d-0e1f2a3b4c5d';

describe('an upload of several files', () => {
  it('refuses a file of another kind and an empty one with a text, and the others of the same upload pass', async () => {
    const sent: string[] = [];
    const outcomes = await uploadExpenses(
      [pdf('hotel.pdf'), new File(['x'], 'notes.txt', { type: 'text/plain' }), pdf('prazen.pdf', 0), new File([new Uint8Array(4)], 'bon.png', { type: 'image/png' })],
      (file) => {
        sent.push(file.name);
        return Promise.resolve({ expenseId: ID, status: 'scanning', alreadyUploaded: false });
      },
    );
    expect(sent.sort()).toEqual(['bon.png', 'hotel.pdf']);
    expect(outcomes.map((outcome) => [outcome.file.name, outcome.kind, outcome.kind === 'refused' ? outcome.reason : null])).toEqual([
      ['hotel.pdf', 'uploaded', null],
      ['notes.txt', 'refused', 'Форматът не се поддържа. Качи PDF, JPG или PNG.'],
      ['prazen.pdf', 'refused', 'Файлът е празен.'],
      ['bon.png', 'uploaded', null],
    ]);
  });

  it('shows the refusal of the api in its words, goes on with the next file, and knows a file that is already there', async () => {
    const keys = new Set<string>();
    const outcomes = await uploadExpenses([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf')], (file, key) => {
      keys.add(key);
      if (file.name === 'a.pdf') return Promise.reject(new ApiError({ status: 400, code: 'UNSUPPORTED_FILE_TYPE', message: 'Този вид файл не се приема. Качи PDF, JPG или PNG.' }));
      return Promise.resolve({ expenseId: ID, status: 'awaiting_confirmation', alreadyUploaded: file.name === 'c.pdf' });
    });
    // Each file has a key of its own.
    expect(keys.size).toBe(3);
    expect(outcomes.map((outcome) => outcome.kind)).toEqual(['refused', 'uploaded', 'known']);
    expect(outcomes[0]).toMatchObject({ reason: 'Този вид файл не се приема. Качи PDF, JPG или PNG.' });
  });

  it('uploads none of more than 50 files', async () => {
    let sent = 0;
    const outcomes = await uploadExpenses(Array.from({ length: 51 }, (_, at) => pdf(`${at}.pdf`)), () => {
      sent += 1;
      return Promise.resolve({ expenseId: ID, status: 'scanning', alreadyUploaded: false });
    });
    expect(sent).toBe(0);
    expect(outcomes.every((outcome) => outcome.kind === 'refused' && outcome.reason === 'Най-много 50 файла наведнъж')).toBe(true);
  });
});
