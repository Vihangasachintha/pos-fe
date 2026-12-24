import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';

const documentPath = new URL('../../be/contracts/p11.openapi.json', import.meta.url);
const fixturePath = new URL('../../be/fixtures/m01/synthetic.json', import.meta.url);
const spec = JSON.parse(await readFile(documentPath, 'utf8'));
const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const { request, catalogue, expected } = fixture.sale;

test('P11 OpenAPI validates requests, original receipts and stable error examples', async () => {
  const api = await SwaggerParser.validate(structuredClone(spec));
  const validator = new Ajv({ allErrors: true });
  addFormats(validator);
  const validateExample = (schema, example) => {
    const validate = validator.compile(schema);
    assert.ok(validate(example), validator.errorsText(validate.errors));
  };
  for (const { post } of Object.values(api.paths)) {
    const key = post.parameters.find(parameter => parameter.in === 'header');
    assert.equal(key.name, 'Idempotency-Key');
    assert.equal(key.required, true);
    validateExample(key.schema, key.example);
    for (const parameter of post.parameters.filter(parameter => parameter.in === 'path')) {
      assert.equal(parameter.required, true);
      validateExample(parameter.schema, expected.response.transaction_id);
    }
    const input = post.requestBody.content['application/json'];
    validateExample(input.schema, input.example);
    for (const response of Object.values(post.responses)) {
      assert.equal(response.headers['X-Request-ID'].schema.format, 'uuid');
      const output = response.content['application/json'];
      for (const example of output.examples ? Object.values(output.examples).map(item => item.value) : [output.example]) {
        validateExample(output.schema, example);
      }
    }
    assert.deepEqual(post.responses['200'].content, post.responses['201'].content);
  }

  const post = api.paths['/sales'].post;
  assert.deepEqual(post.requestBody.content['application/json'].example, request);
  assert.deepEqual(post.responses['201'].content['application/json'].example, expected.response);
  assert.equal(post.parameters[0].example, fixture.sale.operation_key);
  assert.ok(post.responses[expected.changed_payload_status].content['application/json'].examples[expected.changed_payload_code]);
  assert.equal(expected.same_key_additional_effects, 0);

  const validate = validator.compile(post.requestBody.content['application/json'].schema);
  const examples = [
    { ...request, expected_grand_total: 930 },
    { ...request, expected_grand_total: '930.001' },
    { ...request, items: [{ ...request.items[0], quantity: 2 }] },
    { ...request, items: [{ ...request.items[0], quantity: '0.000000' }] },
    { ...request, items: [{ ...request.items[0], quantity: '0.7500001' }] },
    { ...request, payments: [{ payment_method: 'cash', payment_amount: '0.00' }] },
    { ...request, payments: [{ payment_method: 'card', payment_amount: '400.00' }] },
    { ...request, subtotal: '1000.00' },
  ];
  for (const input of examples) assert.equal(validate(input), false, JSON.stringify(input));
});

// Exact arithmetic for the test fixture. Scales are cents, millionths of a unit,
// and ten-thousandths of a percentage point. This code is test-only.
function scale(value, digits) {
  assert.match(value, /^(0|[1-9][0-9]*)(\.[0-9]+)?$/);
  const [whole, fraction = ''] = value.split('.');
  assert.ok(fraction.length <= digits);
  return BigInt(whole + fraction.padEnd(digits, '0'));
}

const cents = value => scale(value, 2);
const units = value => scale(value, 6);
const million = 1_000_000n;
const halfUp = (numerator, denominator) => (numerator + denominator / 2n) / denominator;

test('synthetic split sale and credit reconcile to their original amounts', () => {
  const { assumptions } = fixture;
  for (const field of ['tax', 'fees', 'invoice_discount', 'loyalty_discount']) {
    assert.equal(cents(assumptions[field]), 0n);
  }
  const lines = request.items.map(({ product_id, quantity, expected_unit_billing_price }) => {
    const product = catalogue.find(row => row.product_id === product_id);
    assert.match(product.sku, /^0[0-9]+$/);
    assert.match(product.barcode, /^0[0-9]+$/);
    const listPrice = cents(product.list_price);
    const billed = halfUp(listPrice * (million - scale(product.offer_rate, 4)), million);
    assert.equal(billed, cents(expected_unit_billing_price));
    const sold = units(quantity);
    return {
      product_id,
      billed,
      listExtension: halfUp(listPrice * sold, million),
      soldExtension: halfUp(billed * sold, million),
      balance: units(product.stock_before) - sold,
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.listExtension, 0n);
  const total = lines.reduce((sum, line) => sum + line.soldExtension, 0n);
  const paid = request.payments.reduce((sum, payment) => sum + cents(payment.payment_amount), 0n);
  assert.equal(subtotal, cents(expected.response.subtotal));
  assert.equal(subtotal - total, cents(expected.response.total_discount));
  assert.equal(total, cents(expected.response.grand_total));
  assert.equal(paid, cents(expected.response.confirmed_total));
  assert.equal(total - paid, cents(expected.response.outstanding_balance));
  assert.deepEqual(lines.map(line => line.balance), expected.stock_after_sale.map(units));
  assert.equal(expected.invoice_count, 1);
  assert.equal(request.payments.length, expected.payment_count);
  assert.equal(lines.length, expected.issue_movement_count);

  const returned = fixture.sale.return;
  const originalLine = lines.find(line => line.product_id === returned.sale_line_product_id);
  const credit = halfUp(originalLine.billed * units(returned.quantity), million);
  assert.notEqual(originalLine.billed, cents(returned.changed_catalogue_unit_price));
  assert.equal(credit, cents(expected.credit));
  assert.equal(total - credit, cents(expected.net_sales));
  assert.equal(paid - credit, cents(expected.net_collection));
  assert.equal(total / BigInt(expected.invoice_count), cents(expected.average_ticket));
  assert.equal(expected.response.payment_status, expected.original_payment_status);
});

test('synthetic receipt quantities and historical costs reconcile', () => {
  const { receipts, expected } = fixture.inventory;
  assert.equal(new Set(receipts.map(row => row.batch_id)).size, expected.batches);
  assert.equal(new Set(receipts.map(row => row.operation_key)).size, expected.movements);
  const physical = receipts.reduce((sum, row) => sum + units(row.quantity), 0n);
  const unroundedCost = receipts.reduce((sum, row) => sum + units(row.quantity) * units(row.unit_cost), 0n);
  assert.equal(physical, units(expected.physical_quantity));
  assert.equal(halfUp(unroundedCost, 10_000_000_000n), cents(expected.carrying_cost));
  assert.equal(expected.same_key_additional_effects, 0);
});
