import { describe, expect, test } from 'vitest';
import { pendingMigrations } from './migrations.js';

const initial = { tag: '0000_initial', when: 1_797_214_784_105, hash: 'a1', statements: ['create table app.x ()'] };
const next = { tag: '0001_next', when: 1_797_300_000_000, hash: 'b2', statements: ['alter table app.x add y int'] };
const JOURNAL = [initial, next];

describe('pendingMigrations', () => {
  test('runs every migration on an empty database', () => {
    expect(pendingMigrations([], JOURNAL)).toEqual([initial, next]);
  });

  test('runs only the migrations after the last one done', () => {
    expect(pendingMigrations([{ hash: 'a1', createdAt: initial.when }], JOURNAL)).toEqual([next]);
    expect(
      pendingMigrations(
        [
          { hash: 'a1', createdAt: initial.when },
          { hash: 'b2', createdAt: next.when },
        ],
        JOURNAL,
      ),
    ).toEqual([]);
  });

  test('stops on a database of the old chain and points to the recreation in the README', () => {
    const old = [{ hash: 'old-0042', createdAt: 1_780_000_000_000 }];
    expect(() => pendingMigrations(old, JOURNAL)).toThrow(/old chain of migrations/);
    expect(() => pendingMigrations(old, JOURNAL)).toThrow(/README/);
  });
});
