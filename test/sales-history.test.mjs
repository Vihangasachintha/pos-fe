import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const read = async file => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));

test('M08 OpenAPI preserves string money, return quantities and operation keys', async () => {
  const spec = await read('../../be/contracts/sales-history.openapi.json');
  const api = await SwaggerParser.validate(spec);
  const ajv = new Ajv({ allErrors: true });
  addFormats(ajv);
  for (const path of Object.values(api.paths)) {
    if (!path.post) continue;
    const { schema, example } = path.post.requestBody.content['application/json'];
    const validate = ajv.compile(schema);
    assert.ok(validate(example), ajv.errorsText(validate.errors));
    const key = path.post.parameters.find(parameter => parameter.name === 'Idempotency-Key');
    assert.equal(Boolean(key?.required), path.post.operationId !== 'previewRefund');
    if (key) assert.deepEqual(path.post.responses['200'].content, path.post.responses['201'].content);
  }
  const reserve = api.paths['/sales/{id}/refunds'].post.requestBody.content['application/json'];
  const validate = ajv.compile(reserve.schema);
  assert.equal(validate({ ...reserve.example, legs: [{ ...reserve.example.legs[0], refund_amount: 315 }] }), false);
  assert.equal(validate({ ...reserve.example, lines: [{ ...reserve.example.lines[0], returned_quantity: '1.0000001' }] }), false);
});

test('M08 workflow and error messages exist in English, Sinhala and Tamil', async () => {
  const messages = await read('../src/app/sales-messages.json');
  for (const lang of ['si', 'ta']) {
    assert.deepEqual(Object.keys(messages[lang]).sort(), Object.keys(messages.en).sort());
    assert.ok(Object.values(messages[lang]).every(value => value.trim() && !value.includes('\uFFFD')));
  }
  for (const code of ['REFUND_LIMIT_CHANGED', 'REFUND_STATE_CONFLICT', 'REFUND_REFERENCE_CONFLICT',
    'PAYMENT_REFERENCE_CONFLICT', 'BALANCE_CHANGED', 'IDEMPOTENCY_CONFLICT', 'SALE_STATE_CONFLICT']) {
    assert.ok(messages.en[code]);
  }
});
