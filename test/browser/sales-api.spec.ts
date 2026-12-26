import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { components } from '../../src/app/api.generated';
import identity from '../../src/app/messages.json';
import stock from '../../src/app/stock-controls-messages.json';

test('P11 posts through the Angular origin and Inventory shows the committed issue', async ({ page, baseURL }) => {
  test.skip(process.env['SUPERPOS_ENABLE_DEVELOPMENT_SALES'] !== '1', 'Requires a sales-enabled loopback API');
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password || !baseURL) throw new Error('The browser fixture needs a password and loopback origin');
  const headers = { Origin: new URL(baseURL).origin };
  await page.goto('/inventory');
  await page.getByLabel(identity.en.username, { exact: true }).fill(process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser');
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  const sku = `SALE-${randomUUID().slice(0, 8)}`;
  const create = await page.request.post('/api/v1/products', { headers, data: {
    sku, product_name_english: 'Sale fixture', unit_of_measure: 'piece', unit_selling_price: '140', product_status: 'active',
  } });
  expect(create.status()).toBe(201);
  const { id } = await create.json() as { id: string };
  const opening = await page.request.post('/api/v1/stock-receipts', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { kind: 'opening', verification_reference: 'Browser test count', rows: [
      { product_id: id, received_quantity: '1', unit_purchase_cost: '80' },
    ] },
  });
  expect(opening.status()).toBe(201);

  const data: components['schemas']['SaleRequest'] = {
    customer_id: null,
    expected_grand_total: '140.00',
    items: [{ product_id: id, quantity: '1', expected_unit_billing_price: '140.00' }],
    payments: [{ payment_method: 'cash', payment_amount: '140.00' }],
  };
  const key = randomUUID();
  const submit = (operation: string) => page.request.post('/api/v1/sales', {
    headers: { ...headers, 'Idempotency-Key': operation }, data,
  });
  const response = await submit(key);
  expect(response.status()).toBe(201);
  const posted: components['schemas']['SaleReceipt'] = await response.json();
  expect(posted).toMatchObject({ grand_total: '140.00', confirmed_total: '140.00', outstanding_balance: '0.00' });
  const replay = await submit(key);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toEqual(posted);
  const competing = await submit(randomUUID());
  expect(competing.status()).toBe(409);
  expect(await competing.json()).toMatchObject({ code: 'INSUFFICIENT_STOCK' });

  await page.getByLabel(stock.en.stockSearch).fill(sku);
  const row = page.getByRole('row').filter({ hasText: sku });
  await expect(row).toHaveCount(1);
  await expect(row.getByText(stock.en.stock_out, { exact: true })).toBeVisible();
});
