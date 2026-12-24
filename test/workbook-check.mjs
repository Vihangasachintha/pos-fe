import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const docs = new URL('../../be/docs/superpos/', import.meta.url);
const reference = JSON.parse(await readFile(new URL('fields-reference.json', docs), 'utf8'));

test('field mapping matches the private source workbook hash', async () => {
  const workbook = await readFile(new URL('source/' + reference.workbook, docs));
  assert.equal(createHash('sha256').update(workbook).digest('hex'), reference.sha256);
});
