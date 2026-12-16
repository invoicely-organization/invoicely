// The cursor of the register of the sales documents: the place of the last row of a page, not the row itself.
import { describe, expect, test } from 'vitest';
import { AppError } from '../../common/errors/index.js';
import { cursorOf, positionOfCursor } from './register-cursor.js';

const LAST = { issueDate: '2026-12-08', number: '0000000109', id: '019b5c11-0000-7000-8000-000000000109' };

describe('the cursor of the register', () => {
  test('carries the date of issue, the number and the id of the last row of the page, so the next page starts after that place also when the row is deleted meanwhile', () => {
    expect(cursorOf(LAST)).toBe('2026-12-08_0000000109_019b5c11-0000-7000-8000-000000000109');
    expect(positionOfCursor(cursorOf(LAST))).toEqual(LAST);
  });

  test('no cursor is the first page', () => {
    expect(positionOfCursor(undefined)).toBeNull();
  });

  test.each(['abc', '019b5c11-0000-7000-8000-000000000109', '2026-12-08_109_019b5c11-0000-7000-8000-000000000109', '08.12.2026_0000000109_019b5c11-0000-7000-8000-000000000109'])(
    '„%s“ is not a cursor: 400 on the field cursor',
    (cursor) => {
      let refused: unknown;
      try {
        positionOfCursor(cursor);
      } catch (error) {
        refused = error;
      }
      expect(refused).toBeInstanceOf(AppError);
      expect(refused).toMatchObject({ code: 'VALIDATION_FAILED', status: 400, details: { fields: [{ path: 'cursor' }] } });
    },
  );
});
