import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const contract = await read('../../be/contracts/receiving.openapi.json');
const messages = await read('../src/app/receiving-messages.json');
const identity = await read('../src/app/messages.json');
const administration = await read('../src/app/administration-messages.json');

test('stock location writes use exact workflow and concurrency fields', async () => {
  const api = await SwaggerParser.validate(structuredClone(contract));
  const routes = api.paths;
  assert.equal(api.components.securitySchemes.session.in, 'cookie');
  assert.ok(routes['/api/v1/stock-locations'].post.parameters.some(p => p.name === 'Origin' && p.required));
  assert.ok(routes['/api/v1/stock-locations/{id}'].patch.responses[409]);
  assert.deepEqual(routes['/api/v1/stock-receipts/{id}'].get.responses[200].headers['Cache-Control'].schema.enum, ['no-store']);
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  const location = ajv.compile(api.components.schemas.StockLocationCreate);
  const example = routes['/api/v1/stock-locations'].post.requestBody.content['application/json'].example;
  assert.ok(location(example), ajv.errorsText(location.errors));
  assert.ok(location({ storage_location_name_sinhala: 'ගබඩාව' }));
  assert.ok(location({ storage_location_name: 'Existing caller' }));
  assert.equal(location({ location_status: 'active' }), false);
  assert.equal(location({ ...example, location_status: 'unknown' }), false);
  const change = ajv.compile(api.components.schemas.StockLocationPatch);
  assert.equal(change({ storage_location_name: 'Other' }), false);
  assert.equal(change({ revision: 'a'.repeat(64) }), false);
  assert.ok(change({ revision: 'a'.repeat(64), storage_location_name_tamil: '' }));
  const decimal = ajv.compile(api.components.schemas.StockDecimal);
  assert.ok(decimal('0.125001'));
  assert.equal(decimal(0.125001), false);
  const post = routes['/api/v1/stock-receipts'].post;
  assert.ok(post.parameters.some(p => p.name === 'Idempotency-Key' && p.required));
  assert.ok(post.responses[201] && post.responses[200] && post.responses[409]);
  const receipt = ajv.compile(api.components.schemas.StockReceiptInput);
  const purchase = post.requestBody.content['application/json'].example;
  assert.ok(receipt(purchase), ajv.errorsText(receipt.errors));
  assert.equal(receipt({ ...purchase, supplier_id: undefined }), false);
  assert.equal(receipt({ ...purchase, rows: [{ ...purchase.rows[0], received_quantity: 10 }] }), false);
  assert.ok(receipt({ kind: 'opening', verification_reference: 'Count 1', rows: purchase.rows }), ajv.errorsText(receipt.errors));
  assert.equal(receipt({ kind: 'opening', rows: purchase.rows }), false);
  const history = routes['/api/v1/stock-receipts'].get;
  assert.ok(history.responses[401]);
  assert.deepEqual(history.responses[200].headers['Cache-Control'].schema.enum, ['no-store']);
  const historyContent = history.responses[200].content['application/json'];
  const page = ajv.compile(historyContent.schema);
  assert.ok(page(historyContent.example), ajv.errorsText(page.errors));
  assert.ok(page({ items: [], next_cursor: null }));
  assert.equal(page({ items: [{ ...historyContent.example.items[0], batch_count: -1 }], next_cursor: null }), false);
});

test('receiving labels and contract errors are available in all three locales', () => {
  for (const locale of ['en', 'si', 'ta']) {
    assert.deepEqual(Object.keys(messages[locale]).sort(), Object.keys(messages.en).sort());
    const all = { ...identity[locale], ...administration[locale], ...messages[locale] };
    for (const label of Object.values(messages[locale])) assert.ok(label.trim());
    for (const code of contract.components.schemas.Error.properties.code.enum) assert.ok(all[code]?.trim(), code);
  }
});
