import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const contract = await read('../../be/contracts/stock-controls.openapi.json');
const messages = await read('../src/app/stock-controls-messages.json');

test('stock controls expose paged inventory, movement history and replay-safe adjustments', async () => {
  const api = await SwaggerParser.validate(structuredClone(contract));
  const route = api.paths['/api/v1/stock-adjustments'].post;
  assert.ok(route.parameters.some(parameter => parameter.name === 'Idempotency-Key' && parameter.required));
  assert.ok(route.responses[200] && route.responses[201] && route.responses[409]);
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  const content = route.requestBody.content['application/json'];
  const validate = ajv.compile(content.schema);
  assert.ok(validate(content.example), ajv.errorsText(validate.errors));
  assert.equal(validate({ ...content.example, expected_quantity: 10 }), false);
  assert.equal(validate({ ...content.example, expected_quantity: '' }), false);
  assert.equal(validate({ ...content.example, expected_quantity: '0.0000001' }), false);
  assert.equal(validate({ ...content.example, revision: undefined }), false);
  for (const path of ['/api/v1/inventory', '/api/v1/inventory/{id}', '/api/v1/stock-movements']) {
    assert.ok(api.paths[path].get.parameters.some(parameter => parameter.name === 'cursor'));
    assert.ok(api.paths[path].get.responses[401]);
  }
  const page = ajv.compile(api.components.schemas.OverviewPage);
  assert.ok(page({ items: [{ id: content.example.batch_id, available_stock: '0' }],
    summary: { total_products: 1, total_inventory_value: '0.00' },
    next_cursor: null, business_day: '2026-12-26' }), ajv.errorsText(page.errors));
});

test('stock controls provide messages in English, Sinhala and Tamil', () => {
  for (const locale of ['en', 'si', 'ta']) {
    assert.deepEqual(Object.keys(messages[locale]).sort(), Object.keys(messages.en).sort());
    for (const value of Object.values(messages[locale])) assert.ok(value.trim());
  }
});
