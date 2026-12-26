import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import identity from '../../src/app/messages.json';
import labels from '../../src/app/receiving-messages.json';
import type { components as Catalogue } from '../../src/app/catalogue.generated';
import type { components as Receiving } from '../../src/app/receiving.generated';

test('product handoff posts multiple batches and recovers a lost receipt response after reload', async ({ page, baseURL }, info) => {
  test.setTimeout(90_000);
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password || !baseURL) throw new Error('The isolated browser fixture requires a password and local origin');
  const origin = new URL(baseURL).origin;
  await page.goto('/inventory/receipts');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByLabel(identity.en.username, { exact: true }).fill(process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser');
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/inventory\/receipts$/);
  await expect(page.getByRole('heading', { name: labels.en.receiptHistory })).toBeVisible();

  const token = randomUUID().slice(0, 8);
  const supplier = await page.request.post('/api/v1/suppliers', {
    headers: { Origin: origin }, data: { company_name: 'Receipt Supplier ' + token },
  });
  expect(supplier.status()).toBe(201);
  const supplierID = (await supplier.json()).id as string;
  const create = await page.request.post('/api/v1/products', {
    headers: { Origin: origin }, data: {
      sku: 'REC-' + token, product_name_english: 'Receipt Cartons ' + token,
      unit_of_measure: 'piece', unit_selling_price: '140', product_status: 'active',
    },
  });
  expect(create.status()).toBe(201);
  const product: Catalogue['schemas']['Product'] = await create.json();
  const createWeighted = await page.request.post('/api/v1/products', {
    headers: { Origin: origin }, data: {
      sku: 'REC-KG-' + token, product_name_english: 'Receipt Rice ' + token,
      unit_of_measure: 'kg', unit_selling_price: '140', product_status: 'active',
    },
  });
  expect(createWeighted.status()).toBe(201);
  const weighted: Catalogue['schemas']['Product'] = await createWeighted.json();
  await page.goto('/products/' + product.id + '/edit');
  const handoff = page.locator('main').getByRole('link', { name: labels.en.receiveStock });
  await handoff.click();
  await expect(page).toHaveURL(new RegExp('/inventory/receive/' + product.id + '$'));
  await expect(page.locator('#receive-product-0')).toHaveValue(product.id);
  await page.locator('#receive-supplier').selectOption(supplierID);
  await page.getByLabel('Supplier Invoice Number', { exact: true }).fill('00042');
  const billDate = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
  await page.getByLabel('Supplier Billing Date', { exact: true }).fill(billDate);
  const first = page.getByRole('group', { name: 'Batch 1', exact: true });
  await first.getByLabel('Batch Number', { exact: true }).fill('00017');
  await first.getByLabel('Received Quantity', { exact: true }).fill('10');
  await first.getByLabel('Unit Purchase Cost', { exact: true }).fill('80');
  await page.getByRole('button', { name: labels.en.addReceiptBatch }).click();
  const second = page.getByRole('group', { name: 'Batch 2', exact: true });
  await page.locator('#receive-product-1').selectOption(product.id);
  await second.getByLabel('Batch Number', { exact: true }).fill('00018');
  await second.getByLabel('Received Quantity', { exact: true }).fill('5');
  await second.getByLabel('Unit Purchase Cost', { exact: true }).fill('100.1254');
  await page.setViewportSize({ width: 1045, height: 611 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole('heading', { name: labels.en.receiptBatchList, exact: true })).toBeInViewport();
  await expect(page.locator('#receive-product-0')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('receive-english-1045.png'), fullPage: true });
  await page.getByLabel(identity.en.displayLanguage).selectOption('si');
  await expect(page.getByRole('heading', { name: labels.si.receiveStock })).toBeVisible();
  await page.getByLabel(identity.si.displayLanguage).selectOption('ta');
  await expect(page.getByRole('heading', { name: labels.ta.receiveStock })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  for (const theme of ['graphite', 'pearl']) {
    await page.getByLabel(identity.ta.theme).selectOption(theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath(`receive-${theme}-ta-320.png`), fullPage: true });
  }
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(first.getByLabel('Received Quantity', { exact: true })).toHaveValue('10');
  await expect(second.getByLabel('Received Quantity', { exact: true })).toHaveValue('5');

  const post = page.getByRole('button', { name: labels.en.postReceipt, exact: true });
  let postCount = 0;
  page.on('request', req => {
    if (req.method() === 'POST' && req.url().endsWith('/api/v1/stock-receipts')) postCount++;
  });
  const expiry = second.getByLabel('Expiry Date', { exact: true });
  await expiry.fill('2000-01-01');
  await post.click();
  await expect(second.getByRole('alert')).toHaveText(labels.en.expired_receipt_lot);
  await expect(expiry).toBeFocused();
  expect(postCount).toBe(0);
  await expiry.fill('');

  const arrival = page.getByLabel(labels.en.receivedColombo, { exact: true });
  const originalArrival = await arrival.inputValue();
  await arrival.fill('2099-01-01T08:00');
  await post.click();
  await expect(page.getByText(labels.en.receiptArrivalInvalid)).toBeVisible();
  await expect(arrival).toBeFocused();
  expect(postCount).toBe(0);
  await arrival.fill(originalArrival);

  const secondQuantity = second.getByLabel('Received Quantity', { exact: true });
  await secondQuantity.fill('5.25');
  const rejected = page.waitForResponse(res => res.url().endsWith('/api/v1/stock-receipts') && res.status() === 422);
  await post.click();
  expect((await (await rejected).json()).row_index).toBe(1);
  await expect(second.getByRole('alert')).toHaveText(labels.en.receiptQuantityInvalid);
  await expect(first.getByRole('alert')).toHaveCount(0);
  await expect(secondQuantity).toBeFocused();
  await expect(page.getByLabel('Supplier Billing Date', { exact: true })).toHaveValue(billDate);
  await secondQuantity.fill('5');
  await page.getByRole('button', { name: labels.en.addReceiptBatch }).click();
  const third = page.getByRole('group', { name: 'Batch 3', exact: true });
  await page.locator('#receive-product-2').selectOption(weighted.id);
  await third.getByLabel('Batch Number', { exact: true }).fill('00019');
  await third.getByLabel('Received Quantity', { exact: true }).fill('0.105');
  await third.getByLabel('Unit Purchase Cost', { exact: true }).fill('0');

  const submissions: { key: string; body: unknown }[] = [];
  let committedID = '';
  await page.route('**/api/v1/stock-receipts', async route => {
    submissions.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() });
    const response = await route.fetch();
    if (submissions.length === 1) {
      expect(response.status()).toBe(201);
      committedID = (await response.json()).id;
      await route.abort();
    } else {
      expect(response.status()).toBe(200);
      await route.fulfill({ response });
    }
  });
  await post.click();
  const retry = page.getByRole('button', { name: labels.en.retryReceipt });
  await expect(retry).toBeEnabled();
  await page.reload();
  await expect(retry).toBeEnabled();
  await retry.click();
  await expect(page).toHaveURL(new RegExp('/inventory/receipts/' + committedID + '$'));
  expect(submissions).toHaveLength(2);
  expect(submissions[0].key).toMatch(/^[a-f\d-]{36}$/);
  expect(submissions[1]).toEqual(submissions[0]);
  await expect(page.getByRole('cell', { name: '00017', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '00018', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: labels.en.receiptDetails })).toBeVisible();
  await expect(page.locator('dt', { hasText: labels.en.receiptIdentifier })).toBeVisible();
  await expect(page.locator('dd', { hasText: committedID })).toBeVisible();
  const receiptTable = page.getByRole('region', { name: labels.en.receiptBatches });
  for (const display of ['10 Piece', '5 Piece', '0.105 Kilogram', 'LKR 80.00', 'LKR 100.1254', 'LKR 0.00']) {
    await expect(receiptTable.getByRole('cell', { name: display, exact: true })).toBeVisible();
  }
  for (const theme of ['graphite', 'pearl']) {
    await page.getByLabel(identity.en.theme).selectOption(theme);
    await expect(page.locator('.receipt-facts dt').first()).toHaveCSS('font-size', '14px');
    await expect(page.locator('.receipt-facts dd').first()).toHaveCSS('font-weight', '700');
    await expect(receiptTable.getByRole('columnheader').first()).toHaveCSS('font-weight', '700');
    await page.screenshot({ path: info.outputPath(`receipt-${theme}-en-1440.png`), fullPage: true });
  }
  await page.getByLabel(identity.en.displayLanguage).selectOption('si');
  await expect(page.getByRole('heading', { name: labels.si.receiptDetails })).toBeVisible();
  await page.getByLabel(identity.si.displayLanguage).selectOption('ta');
  await expect(page.getByRole('heading', { name: labels.ta.receiptDetails })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  const narrowTable = page.getByRole('region', { name: labels.ta.receiptBatches });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect.poll(() => narrowTable.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await narrowTable.focus();
  await expect(narrowTable).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('receipt-pearl-ta-320.png'), fullPage: true });
  const record: Receiving['schemas']['StockReceipt'] = await (await page.request.get('/api/v1/stock-receipts/' + committedID)).json();
  expect(record.supplier_billing_date).toBe(billDate);
  expect(record.rows.map(row => row.received_quantity).sort()).toEqual(['0.105000', '10.000000', '5.000000']);
  expect(record.rows.map(row => row.unit_purchase_cost).sort()).toEqual(['0.000000', '100.125400', '80.000000']);
  const stocked: Catalogue['schemas']['Product'] = await (await page.request.get('/api/v1/products/' + product.id)).json();
  expect(stocked.available_stock).toBe('15.000000');

  await page.locator('main').getByRole('link', { name: labels.ta.receiptHistory }).click();
  await expect(page).toHaveURL(/\/inventory\/receipts$/);
  await expect(page.getByRole('heading', { name: labels.ta.receiptHistory })).toBeVisible();
  await expect(page.getByRole('link', { name: committedID })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('receipt-history-pearl-ta-320.png'), fullPage: true });
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await page.getByLabel(identity.en.theme).selectOption('graphite');
  await page.setViewportSize({ width: 1440, height: 800 });
  const search = page.getByRole('searchbox', { name: labels.en.receiptHistorySearch });
  await search.fill('missing-' + token);
  await expect(page.getByText(labels.en.receiptHistoryNoMatches)).toBeVisible();
  await search.fill('00042');
  const historyRow = page.getByRole('row').filter({ hasText: committedID });
  await expect(historyRow.getByRole('cell', { name: 'Receipt Supplier ' + token })).toBeVisible();
  await expect(historyRow.getByRole('cell', { name: '00042', exact: true })).toBeVisible();
  await expect(historyRow.getByRole('cell', { name: '3', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('receipt-history-graphite-en-1440.png'), fullPage: true });
  await historyRow.getByRole('link', { name: committedID }).click();
  await expect(page).toHaveURL(new RegExp('/inventory/receipts/' + committedID + '$'));
  await expect(page.getByRole('cell', { name: '00017', exact: true })).toBeVisible();
  const receiptHistory = page.locator('main').getByRole('link', { name: labels.en.receiptHistory, exact: true });
  const storageLocations = page.locator('main').getByRole('link', { name: labels.en.stockLocations, exact: true });
  for (const [theme, outline] of [['graphite', 'rgb(128, 132, 143)'], ['pearl', 'rgb(112, 116, 129)']]) {
    await page.getByLabel(identity.en.theme).selectOption(theme);
    for (const action of [receiptHistory, storageLocations]) {
      await expect(action).toHaveCSS('border-top-width', '1px');
      await expect(action).toHaveCSS('border-top-color', outline);
    }
  }
  await receiptHistory.focus();
  await page.keyboard.press('Tab');
  await expect(storageLocations).toBeFocused();
  await expect(storageLocations).toHaveCSS('outline-style', 'solid');
  await expect(storageLocations).toHaveCSS('outline-width', '3px');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
