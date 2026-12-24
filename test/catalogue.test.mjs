import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const source = await read('../../be/contracts/catalogue.openapi.json');
const messages = await read('../src/app/catalogue-messages.json');
const identity = await read('../src/app/messages.json');
const administration = await read('../src/app/administration-messages.json');

test('M04 catalogue contract preserves text codes and exact decimal input', async () => {
  const api = await SwaggerParser.validate(structuredClone(source));
  assert.equal(api.components.securitySchemes.session.in, 'cookie');
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  for (const operations of Object.values(api.paths)) {
    for (const [method, operation] of Object.entries(operations)) {
      assert.ok(operation.responses[401]);
      if (method !== 'get') assert.ok(operation.parameters.some(p => p.name === 'Origin' && p.required));
      for (const response of Object.values(operation.responses)) {
        assert.deepEqual(response.headers['Cache-Control'].schema.enum, ['no-store']);
      }
    }
  }
  const create = ajv.compile(api.components.schemas.ProductCreate);
  const example = api.paths['/api/v1/products'].post.requestBody.content['application/json'].example;
  assert.ok(create(example), ajv.errorsText(create.errors));
  assert.equal(create({ ...example, barcode: 101 }), false);
  assert.equal(create({ ...example, unit_selling_price: 350 }), false);
  assert.equal(create({ ...example, unit_selling_price: '350.001' }), false);
  assert.equal(create({ ...example, offer_rate: '100.0001' }), false);
  assert.equal(create({ ...example, available_stock: '1' }), false);
  assert.equal(create({ ...example, minimum_stock_quantity: '0.0000001' }), false);
  assert.ok(create({ ...example, unit_of_measure: 'kg', minimum_stock_quantity: '0.750001' }));
  assert.equal(ajv.compile(api.components.schemas.ProductPatch)({ offer_rate: '10' }), false);
  const createBrand = ajv.compile(api.components.schemas.BrandCreate);
  assert.ok(createBrand({ brand_name: 'Existing brand format' }));
  const translatedBrand = api.paths['/api/v1/brands'].post.requestBody.content['application/json'].example;
  assert.ok(createBrand(translatedBrand), ajv.errorsText(createBrand.errors));
  assert.equal(createBrand({ brand_name_tamil: 'பெயர்' }), false);
  assert.ok(ajv.compile(api.components.schemas.BrandPatch)({ revision: 'a'.repeat(64), brand_name_tamil: '' }));
});

test('all catalogue messages and API errors have en, si and ta labels', () => {
  for (const locale of ['en', 'si', 'ta']) {
    assert.deepEqual(Object.keys(messages[locale]).sort(), Object.keys(messages.en).sort());
    for (const value of Object.values(messages[locale])) assert.ok(value.trim());
    const all = { ...identity[locale], ...administration[locale], ...messages[locale] };
    for (const code of source.components.schemas.Error.properties.code.enum) assert.ok(all[code]?.trim(), code);
  }
});
