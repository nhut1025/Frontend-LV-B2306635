import assert from 'node:assert/strict';
import test from 'node:test';
import { getSmallestAdequateTables } from '../src/utils/tableCapacity.js';

test('returns only available tables with the smallest capacity that fits', () => {
  const tables = [
    { id: 1, capacity: 6 },
    { id: 2, capacity: 8 },
    { id: 3, capacity: 6 },
    { id: 4, capacity: 4 },
  ];

  assert.deepEqual(getSmallestAdequateTables(tables, 5), [tables[0], tables[2]]);
});

test('uses the next larger capacity when no closer table is available', () => {
  const tables = [{ id: 1, capacity: 8 }, { id: 2, capacity: 10 }];

  assert.deepEqual(getSmallestAdequateTables(tables, 5), [tables[0]]);
});

test('returns no single-table suggestion when all tables are undersized', () => {
  assert.deepEqual(getSmallestAdequateTables([{ id: 1, capacity: 4 }], 5), []);
});
