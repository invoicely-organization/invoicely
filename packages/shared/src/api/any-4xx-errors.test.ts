// INV-197 К1: the review warning on packages/shared/src/api/errors.ts:53 of PR #27 ("REQUEST_REJECTED се приема с всеки
// 4xx. Това е изключение от ADR-002 §8 ... Fix: кодът не се променя. Йоан да потвърди REQUEST_REJECTED ... Ако посочи
// друг код, сменят се само ERROR_CODES и ANY_4XX_ERRORS.").
//
// The confirmation itself is Yoan's (in INV-193, a new task or ADR-002 §8) and no test can give it. What the code must
// keep until then is pinned here: the exception to "всеки код има своя статус" is exactly one code, REQUEST_REJECTED,
// and it lives in ANY_4XX_ERRORS and ERROR_CODES. If Yoan names another code, these literals change with it.
import { describe, expect, test } from 'vitest';
import { ANY_4XX_ERRORS, ERROR_CODES, isStatusOf } from './errors.ts';

describe('К1: the exception of ADR-002 §8 stays one code, REQUEST_REJECTED, until Yoan confirms it', () => {
  test('К1: ANY_4XX_ERRORS is exactly [REQUEST_REJECTED]', () => {
    expect(ANY_4XX_ERRORS).toEqual(['REQUEST_REJECTED']); // К1: "кодът не се променя"; one exception, not more
  });

  test('К1: ERROR_CODES still has REQUEST_REJECTED', () => {
    expect(ERROR_CODES as readonly string[]).toContain('REQUEST_REJECTED'); // К1: "сменят се само ERROR_CODES и ANY_4XX_ERRORS"
  });

  test('К1: every other code keeps its own status: none of them is accepted with any 4xx', () => {
    // ADR-002 §8: "всеки код има своя статус"; 418 is a 4xx no code of the contract owns.
    const others = ERROR_CODES.filter((code) => code !== 'REQUEST_REJECTED');
    expect(others.filter((code) => isStatusOf(code, 418))).toEqual([]);
    expect(isStatusOf('REQUEST_REJECTED', 418)).toBe(true); // К1: "REQUEST_REJECTED се приема с всеки 4xx"
  });
});
