import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const contract = await read('../../be/contracts/administration.openapi.json');
const reference = await read('../../be/docs/superpos/fields-reference.json');
const messages = await read('../src/app/messages.json');
const administration = await read('../src/app/administration-messages.json');
const placements = await read('../src/app/placement-messages.json');

test('administration contract validates revisioned writes, cookie access and representative results', async () => {
  const api = await SwaggerParser.validate(structuredClone(contract));
  // OpenAPI permits required-only anyOf members for the two optional name fields.
  const validator = new Ajv({ allErrors: true, strictRequired: false, strictTypes: false });
  addFormats(validator);
  assert.equal(api.components.securitySchemes.sessionCookie.in, 'cookie');
  assert.deepEqual(api.security, [{ sessionCookie: [] }]);
  for (const [path, route] of Object.entries(api.paths)) {
    for (const [method, operation] of Object.entries(route)) {
      assert.ok(operation.responses[401], path);
      if (method !== 'get') {
        assert.ok(operation.parameters.some(parameter => parameter.name === 'Origin' && parameter.required));
        const body = operation.requestBody.content['application/json'];
        const validate = validator.compile(body.schema);
        assert.ok(validate(body.example), validator.errorsText(validate.errors));
      }
      for (const result of Object.values(operation.responses)) {
        assert.equal(result.headers['X-Request-ID'].schema.format, 'uuid');
        assert.deepEqual(result.headers['Cache-Control'].schema.enum, ['no-store']);
        const body = result.content['application/json'];
        const validate = validator.compile(body.schema);
        for (const example of [body.example, ...Object.values(body.examples ?? {}).map(item => item.value)].filter(Boolean)) {
          assert.ok(validate(example), validator.errorsText(validate.errors));
        }
      }
    }
  }
  const schemas = api.components.schemas;
  const create = validator.compile(schemas.SupplierCreate);
  assert.equal(create({ phone_number: '0712345678' }), false);
  assert.equal(create({ company_name: 'A', phone_number: 712345678 }), false);
  assert.equal(create({ company_name: 'A', phone_number: '0712345678' }), true);
  assert.equal(validator.compile(schemas.SupplierPatch)({ supplier_status: 'inactive' }), false);
  assert.equal(validator.compile(schemas.FieldPatch)({ revision: 'a'.repeat(64), changes: [{ key: 'phone_number', enabled: null }] }), false);
});

test('all administration messages and workbook page and section labels cover all three locales', () => {
  const allPlaces = new Set(reference['Page fields'].flatMap(item => [item.page, item.section]));
  for (const name of allPlaces) {
    for (const lang of ['en', 'si', 'ta']) assert.ok(placements[name]?.[lang].trim(), name);
  }
  for (const lang of ['en', 'si', 'ta']) {
    assert.deepEqual(Object.keys(administration[lang]).sort(), Object.keys(administration.en).sort());
    const labels = { ...messages[lang], ...administration[lang] };
    for (const code of contract.components.schemas.Error.properties.code.enum) assert.ok(labels[code]?.trim(), code);
    for (const value of Object.values(administration[lang])) assert.ok(value.trim());
  }
});
