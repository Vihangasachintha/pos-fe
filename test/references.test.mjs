import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const docs = new URL('../../docs/superpos/', import.meta.url);
const reference = JSON.parse(await readFile(new URL('fields-reference.json', docs), 'utf8'));

test('field mapping matches the source workbook hash and baseline counts', async () => {
  const workbook = await readFile(new URL('source/' + reference.workbook, docs));
  assert.equal(createHash('sha256').update(workbook).digest('hex'), reference.sha256);
  const stored = reference['Stored fields'];
  const calculated = reference['Calculated fields'];
  const switches = reference['Admin controls'];
  const placements = reference['Page fields'];
  assert.equal(stored.length, 190);
  assert.equal(new Set(stored.map(row => row.table)).size, 22);
  assert.equal(new Set(stored.map(row => row.table + '.' + row.column)).size, 190);
  assert.equal(calculated.length, 48);
  const calculations = new Set(calculated.map(row => row.key));
  assert.equal(calculations.size, 44);
  assert.deepEqual(calculated.filter((row, i) => calculated.findIndex(other => other.key === row.key) < i)
    .map(row => row.key).sort(), ['available_stock', 'nearest_expiry_date', 'stock_status', 'total_products']);
  const keys = new Set(switches.map(row => row.key));
  assert.equal(switches.length, 170);
  assert.equal(keys.size, 170);
  assert.ok(keys.has('phone_number'));
  assert.ok(keys.has('admin_phone_number'));
  assert.equal(placements.length, 310);
  for (const placement of placements) assert.ok(keys.has(placement.key), JSON.stringify(placement));
});
