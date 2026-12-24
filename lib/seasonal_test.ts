// @ts-nocheck -- runs under Deno: deno test --sloppy-imports lib/seasonal_test.ts
import assert from 'node:assert/strict';
import { seasonalTheme } from './seasonal.ts';

Deno.test('winter runs from 1 December to 10 January, both days included', () => {
  for (const date of [new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1), new Date(2027, 0, 10, 23, 59)]) {
    assert.equal(seasonalTheme(date), 'winter', date.toString());
  }
});

Deno.test('no season outside those days', () => {
  for (const date of [new Date(2026, 10, 30, 23, 59), new Date(2027, 0, 11), new Date(2027, 5, 15)]) {
    assert.equal(seasonalTheme(date), null, date.toString());
  }
});
