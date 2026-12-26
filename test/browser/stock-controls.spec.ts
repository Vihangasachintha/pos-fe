import { expect, test, type Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import identity from '../../src/app/messages.json';
import administration from '../../src/app/administration-messages.json';
import catalogue from '../../src/app/catalogue-messages.json';
import labels from '../../src/app/stock-controls-messages.json';

test('inventory reconciles and adjustment retry returns the committed ledger entry', async ({ page, baseURL }, info) => {
  test.setTimeout(110_000);
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password || !baseURL) throw new Error('The browser fixture needs a password and loopback origin');
  const headers = { Origin: new URL(baseURL).origin };
  await page.goto('/inventory');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByLabel(identity.en.username, { exact: true }).fill(process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser');
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/inventory$/);

  const sku = 'INV-' + randomUUID().slice(0, 8);
  const create = await page.request.post('/api/v1/products', { headers, data: {
    sku, product_name_english: 'Inventory sample ' + sku, unit_of_measure: 'piece', unit_selling_price: '140',
    product_status: 'active',
  } });
  expect(create.status()).toBe(201);
  const product = await create.json() as { id: string };
  const supplied = await page.request.post('/api/v1/suppliers', { headers, data: { company_name: 'History ' + sku } });
  expect(supplied.status()).toBe(201);
  const supplier = await supplied.json() as { id: string; revision: string };
  const receipt = await page.request.post('/api/v1/stock-receipts', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { kind: 'purchase', supplier_id: supplier.id, supplier_invoice_number: '00062', rows: [
      { product_id: product.id, batch_number: '00062', received_quantity: '10', unit_purchase_cost: '80' },
    ] },
  });
  expect(receipt.status()).toBe(201);
  const deactivated = await page.request.patch('/api/v1/suppliers/' + supplier.id, { headers, data: {
    supplier_status: 'inactive', revision: supplier.revision,
  } });
  expect(deactivated.status()).toBe(200);
  await page.route('**/api/v1/inventory?q=missing-stock-fixture', route => route.abort('failed'), { times: 1 });
  await page.getByLabel(labels.en.stockSearch).fill('missing-stock-fixture');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: administration.en.retry, exact: true }).click();
  await expect(page.getByText(labels.en.stockNoMatches)).toBeVisible();
  await page.getByLabel(labels.en.stockSearch).fill(sku);
  const row = page.getByRole('row').filter({ hasText: sku });
  await expect(row).toHaveCount(1);
  const filterPanel = page.getByRole('region', { name: labels.en.stockFilters, exact: true });
  const resultsPanel = page.getByRole('region', { name: labels.en.stockResults, exact: true });
  const moreFilters = filterPanel.getByText(labels.en.stockMoreFilters, { exact: true });
  await page.setViewportSize({ width: 1440, height: 800 });
  await moreFilters.click();
  const dropdown = (name: string) => filterPanel.getByRole('combobox', { name, exact: true });
  const category = dropdown('Category');
  const brand = dropdown('Brand');
  const supplierDropdown = dropdown('Supplier');
  const location = dropdown('Storage Location');
  const expiry = dropdown('Expiry Status');
  const bounds = async (control: Locator) => {
    const box = await control.boundingBox();
    if (!box) throw new Error('Expected a visible filter control');
    return box;
  };
  const dateInputs = filterPanel.locator('.stock-date-range input[type="date"]');
  const warningWindow = filterPanel.getByRole('spinbutton', { name: labels.en.stockWarningDays, exact: true });
  await expect(dateInputs).toHaveCount(6);
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const [first, second, third, fourth, fifth, status] = await Promise.all(
      [category, brand, supplierDropdown, location, expiry, dropdown('Stock Status')].map(bounds),
    );
    expect(Math.abs(first.y - second.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.y - third.y)).toBeLessThanOrEqual(1);
    expect(third.x).toBeGreaterThan(second.x);
    expect(fourth.y).toBeGreaterThan(first.y + first.height);
    expect(Math.abs(fourth.y - fifth.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(fourth.x - first.x)).toBeLessThanOrEqual(1);
    expect(first.width).toBeLessThanOrEqual(272);
    expect(Math.abs(fifth.width - first.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(status.width - first.width)).toBeLessThanOrEqual(1);
    const [warning, ...dates] = await Promise.all([warningWindow, ...await dateInputs.all()].map(bounds));
    for (const date of dates) expect(Math.abs(date.y - warning.y)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1440, height: 800 });
  const filterBounds = await filterPanel.boundingBox();
  const resultsBounds = await resultsPanel.boundingBox();
  expect(resultsBounds!.y - (filterBounds!.y + filterBounds!.height)).toBeGreaterThanOrEqual(12);
  await expiry.selectOption('expired');
  await expect(resultsPanel.getByText(labels.en.stockNoMatches)).toBeVisible();
  await expiry.selectOption('');
  await expect(row).toBeVisible();
  await expect(page.getByText('LKR 800.00', { exact: true })).toBeVisible();
  for (const theme of ['graphite', 'pearl']) {
    await page.getByLabel(identity.en.theme).selectOption(theme);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath(`inventory-filters-${theme}-1440.png`) });
  }
  await page.setViewportSize({ width: 1049, height: 611 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1049);
  expect(Math.abs((await bounds(category)).y - (await bounds(supplierDropdown)).y)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 800, height: 700 });
  expect(Math.abs((await bounds(category)).y - (await bounds(brand)).y)).toBeLessThanOrEqual(1);
  expect((await bounds(supplierDropdown)).y).toBeGreaterThan((await bounds(category)).y);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(expiry).toBeVisible();
  expect((await expiry.boundingBox())!.y).toBeGreaterThan((await category.boundingBox())!.y);
  await page.getByLabel(identity.en.displayLanguage).selectOption('ta');
  await expect(page.getByRole('region', { name: labels.ta.stockFilters, exact: true })).toBeVisible();
  await page.evaluate(() => document.documentElement.style.fontSize = '200%');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  await page.setViewportSize({ width: 1440, height: 800 });
  const supplierFilter = page.locator('#supplier_id');
  const supplierPicker = page.locator('superpos-catalogue-choice').filter({ has: supplierFilter });
  await supplierPicker.getByText(catalogue.en.searchChoices, { exact: true }).click();
  await expect.poll(async () => Math.abs((await bounds(location)).y - (await bounds(expiry)).y)).toBeLessThanOrEqual(1);
  await supplierPicker.getByRole('searchbox').fill('History ' + sku);
  await supplierFilter.selectOption(supplier.id, { timeout: 8000 });
  await expect(supplierFilter).toHaveValue(supplier.id);
  await moreFilters.click();
  await expect(page.getByText('LKR 800.00', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: labels.en.stockDetails }).click();
  await page.getByRole('button', { name: labels.en.stockAdjust }).click();
  const form = page.getByRole('region', { name: labels.en.stockAdjustment });
  await form.getByLabel(labels.en.stockOperation).selectOption('damage');
  await form.getByRole('button', { name: labels.en.stockPreview }).click();
  await expect(form.getByRole('alert')).toHaveText(labels.en.stock_invalid_quantity);
  await expect(form.getByLabel(labels.en.stockAffectedQuantity)).toBeFocused();
  await form.getByLabel(labels.en.stockAffectedQuantity).fill('2');
  await form.getByLabel('Reason', { exact: true }).fill('Torn browser fixture carton');
  await page.getByLabel(identity.en.displayLanguage).selectOption('si');
  await expect(page.getByLabel(labels.si.stockAffectedQuantity)).toHaveValue('2');
  await page.getByLabel(identity.si.displayLanguage).selectOption('ta');
  await expect(page.getByLabel(labels.ta.stockAffectedQuantity)).toHaveValue('2');
  for (const theme of ['graphite', 'pearl']) {
    await page.getByLabel(identity.ta.theme).selectOption(theme);
    for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: info.outputPath(`inventory-${theme}-ta-320.png`), fullPage: true });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => document.documentElement.style.fontSize = '200%');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.getByLabel(identity.ta.displayLanguage).selectOption('en');
  await form.getByRole('button', { name: labels.en.stockPreview }).click();
  await expect(form.getByRole('cell', { name: '-2', exact: true })).toBeVisible();
  await expect(form.getByRole('cell', { name: '+2', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('inventory-preview-pearl-1440.png'), fullPage: true });

  let originalKey: string | undefined;
  await page.route('**/api/v1/stock-adjustments', async route => {
    originalKey = route.request().headers()['idempotency-key'];
    const result = await route.fetch();
    expect(result.status()).toBe(201);
    await route.abort('failed');
  }, { times: 1 });
  await form.getByRole('button', { name: labels.en.stockConfirm }).click();
  await expect(form.getByText(labels.en.stockUncertain)).toBeVisible();
  await page.reload();
  const request = page.waitForResponse(response => response.url().endsWith('/api/v1/stock-adjustments'));
  await page.getByRole('button', { name: labels.en.stockRetryPosting }).click();
  const replay = await request;
  expect(replay.status()).toBe(200);
  expect(replay.request().headers()['idempotency-key']).toBe(originalKey);
  await expect(page.getByText(labels.en.stockPosted, { exact: false })).toBeVisible();
  await page.getByRole('status').filter({ hasText: labels.en.stockPosted }).getByRole('link', { name: labels.en.stockMovements }).click();
  await expect(page).toHaveURL(/\/inventory\/movements\?reference=/);
  await expect(filterPanel.getByRole('combobox', { name: 'Movement Type', exact: true })).toBeVisible();
  await expect(resultsPanel).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Torn browser fixture carton' })).toHaveCount(2);
  await expect(page.getByRole('cell', { name: '-2 pc', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: '+2 pc', exact: true })).toBeVisible();
  await page.getByRole('button', { name: labels.en.stockClearFilters }).click();
  await expect(page).toHaveURL(/\/inventory\/movements$/);
  await expect(page.getByRole('cell', { name: 'Receipt', exact: true }).first()).toBeVisible();
});
