import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import identity from '../../src/app/messages.json';
import administration from '../../src/app/administration-messages.json';
import messages from '../../src/app/catalogue-messages.json';

async function signIn(page: Page, path: string): Promise<void> {
  const password = process.env['SUPERPOS_E2E_PASSWORD'];
  if (!password) throw new Error('Set SUPERPOS_E2E_PASSWORD for the isolated browser fixture');
  await page.goto(path);
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByLabel(identity.en.username, { exact: true }).fill(process.env['SUPERPOS_E2E_CATALOGUE_USERNAME'] || 'm04.browser');
  await page.getByLabel(identity.en.password, { exact: true }).fill(password);
  const session = page.waitForResponse(r => r.url().endsWith('/api/v1/sessions') && r.request().method() === 'POST');
  await page.getByRole('button', { name: identity.en.signIn, exact: true }).click();
  expect((await session).status()).toBe(201);
  await expect(page).toHaveURL(new RegExp(path + '$'));
}

test('T03 and T04 manage classifications and create, scan and edit a zero-stock SKU', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await signIn(page, '/products/setup');
  const suffix = randomUUID().slice(0, 8);
  const name = 'Acceptance Cartons ' + suffix;
  const first = 'Pantry ' + suffix;
  const second = 'Shelf ' + suffix;
  const brand = 'Example Brand ' + suffix;
  const brandSinhala = 'වෙළඳ නාමය ' + suffix;
  const brandTamil = 'வர்த்தகப் பெயர் ' + suffix;
  const sku = '000101-' + suffix;
  const barcode = '0000000000101-' + suffix;
  const categorySection = page.locator('superpos-classification-directory').first();
  const brandSection = page.locator('superpos-classification-directory').last();
  for (const label of [first, second]) {
    await categorySection.getByRole('button', { name: messages.en.newCategory }).click();
    const dialog = categorySection.getByRole('dialog');
    await dialog.locator('[name=category_name_english]').fill(label);
    await dialog.getByRole('button', { name: identity.en.save, exact: true }).click();
    await expect(categorySection.getByText(label, { exact: true })).toBeVisible();
  }
  await brandSection.getByRole('button', { name: messages.en.newBrand }).click();
  const brandDialog = brandSection.getByRole('dialog');
  await brandDialog.locator('[name=brand_name]').fill(brand);
  await brandDialog.getByLabel(messages.en.brand_name_sinhala).fill(brandSinhala);
  await brandDialog.getByLabel(messages.en.brand_name_tamil).fill(brandTamil);
  await brandDialog.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(brandSection.getByText(brand, { exact: true })).toBeVisible();
  await brandSection.getByRole('button', { name: messages.en.editClassification }).click();
  await expect(brandDialog.getByLabel(messages.en.brand_name_sinhala)).toHaveValue(brandSinhala);
  await expect(brandDialog.getByLabel(messages.en.brand_name_tamil)).toHaveValue(brandTamil);
  await brandDialog.getByRole('button', { name: identity.en.cancel, exact: true }).click();

  await page.getByRole('link', { name: messages.en.backToProducts }).click();
  await page.getByRole('link', { name: messages.en.newProduct }).click();
  await page.locator('#product-product_name_english').fill(name);
  await page.locator('#product-product_name_tamil').fill('பெட்டிகள் ' + suffix);
  await page.locator('#product-sku').fill(sku);
  await page.locator('#product-barcode').fill(barcode);
  await page.locator('#product-unit_selling_price').fill('350.00');
  await page.locator('#product-offer_rate').fill('10');
  await page.locator('#product-product_status').selectOption('active');
  await page.locator('#product-category_id').selectOption({ label: first });
  const language = page.locator('.top-bar select').first();
  const brandChoice = page.locator('#product-brand_id');
  await language.selectOption('si');
  await brandChoice.selectOption({ label: brandSinhala });
  await language.selectOption('ta');
  await expect(brandChoice.locator('option:checked')).toHaveText(brandTamil);
  await language.selectOption('en');
  await expect(brandChoice.locator('option:checked')).toHaveText(brand);
  await expect(page.locator('#product-billing-preview')).toHaveText('LKR 315.00');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    canvas.getContext('2d')?.fillRect(0, 0, 2, 2);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#product-product_image').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(image!, 'base64') });
  await page.locator('#product-minimum_stock_quantity').fill('0.25');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page.locator('#product-minimum_stock_quantity')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#product-minimum_stock_quantity')).toBeFocused();
  await page.locator('#product-minimum_stock_quantity').fill('2');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page).toHaveURL(/\/products\/[a-f0-9-]+\/edit$/);
  await expect(page.locator('#product-billing-preview')).toHaveText('LKR 315.00');
  await expect(page.locator('.product-photo')).toBeVisible();
  await page.getByRole('link', { name: messages.en.backToProducts }).click();

  const search = page.locator('#product-search');
  await expect(search).toBeVisible();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const requests: string[] = [];
  const recordSearch = (request: { url(): string }) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/v1/products' && url.searchParams.has('q')) {
      requests.push(url.searchParams.get('q') ?? '');
    }
  };
  page.on('request', recordSearch);
  await search.fill('partial barcode');
  await page.clock.runFor(250);
  expect(requests).toHaveLength(0);
  await search.fill('');
  await search.pressSequentially(barcode);
  await search.press('Enter');
  await page.clock.runFor(499);
  expect(requests).toHaveLength(0);
  const filtered = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === '/api/v1/products' && url.searchParams.get('q') === barcode;
  }, { timeout: 5000 });
  await page.clock.runFor(25);
  await filtered;
  expect(requests).toEqual([barcode]);
  page.off('request', recordSearch);
  await page.clock.resume();
  const row = page.getByRole('row').filter({ hasText: barcode });
  await language.selectOption('si');
  await expect(row).toContainText(brandSinhala);
  await language.selectOption('ta');
  await expect(row).toContainText(brandTamil);
  await language.selectOption('en');
  await expect(row).toContainText(name);
  await expect(row).toContainText('LKR 315.00');
  await expect(row.getByRole('cell', { name: 'LKR 315.00', exact: true })).toHaveCSS('white-space', 'nowrap');
  await expect(row).toContainText(messages.en.out);
  await expect(row.getByRole('cell', { name: '0', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 800 });
  await row.getByRole('button', { name: messages.en.viewProduct }).click();
  const productDetail = page.getByRole('dialog', { name: messages.en.viewProduct });
  await expect(productDetail.getByText(first, { exact: true })).toBeVisible();
  const productPanel = productDetail.locator('.admin-panel');
  const editProduct = productDetail.getByRole('link', { name: messages.en.editProduct });
  for (const width of [1440, 1045]) {
    await page.setViewportSize({ width, height: width === 1440 ? 800 : 611 });
    await expect.poll(async () => (await productPanel.boundingBox())?.width ?? 0).toBeGreaterThan(width * 0.94);
    await expect.poll(() => productDetail.evaluate(dialog => dialog.scrollHeight <= dialog.clientHeight)).toBe(true);
    await expect(editProduct).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`product-detail-${width}.png`) });
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => productDetail.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  await expect.poll(() => productPanel.evaluate(panel => panel.scrollHeight <= panel.clientHeight)).toBe(true);
  await editProduct.scrollIntoViewIfNeeded();
  await expect(editProduct).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.keyboard.press('Escape');
  await expect(row.getByRole('button', { name: messages.en.viewProduct })).toBeFocused();

  await page.getByRole('link', { name: messages.en.catalogueSetup }).click();
  const source = page.locator('.classification-list li').filter({ hasText: first });
  await source.getByRole('button', { name: messages.en.editClassification }).click();
  await categorySection.getByRole('dialog').locator('[name=category_name_english]').fill(first + ' renamed');
  await categorySection.getByRole('dialog').getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(source).toContainText(first + ' renamed');
  await source.getByRole('button', { name: messages.en.deleteClassification }).click();
  await categorySection.getByRole('dialog').getByRole('button', { name: messages.en.deleteClassification }).click();
  await expect(categorySection.getByRole('alert')).toContainText(messages.en.classification_referenced);
  await page.keyboard.press('Escape');
  await source.getByRole('button', { name: messages.en.reassignProducts }).click();
  const reassignment = categorySection.getByRole('dialog');
  await reassignment.locator('#categories-replacement').selectOption({ label: second });
  await reassignment.getByRole('button', { name: administration.en.preview, exact: true }).click();
  await expect(reassignment.getByRole('status')).toContainText(messages.en.affectedProducts + ' 1');
  await reassignment.getByRole('button', { name: messages.en.reassignProducts }).click();
  await expect(reassignment).not.toBeVisible();

  await page.getByRole('link', { name: messages.en.backToProducts }).click();
  await page.locator('#product-search').fill(barcode);
  await expect(row).toContainText(second);
  await page.locator('.top-bar select').last().selectOption('graphite');
  await page.screenshot({ path: testInfo.outputPath('catalogue-graphite.png') });
  await row.getByRole('button', { name: messages.en.viewProduct }).click();
  await page.getByRole('dialog').getByRole('link', { name: messages.en.editProduct }).click();
  await page.locator('#product-offer_rate').fill('20');
  await expect(page.locator('#product-billing-preview')).toHaveText('LKR 280.00');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: identity.en.saved })).toBeVisible();
  await page.getByRole('link', { name: messages.en.backToProducts }).click();
  await page.locator('#product-search').fill(barcode);
  await expect(row).toContainText('LKR 280.00');
  await page.getByRole('link', { name: messages.en.newProduct }).click();
  await page.locator('#product-product_name_english').fill('Duplicate ' + suffix);
  await page.locator('#product-sku').fill(sku + '-duplicate');
  await page.locator('#product-barcode').fill(barcode);
  await page.locator('#product-unit_selling_price').fill('350');
  await page.getByRole('button', { name: identity.en.save, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(messages.en.duplicate_catalogue_field);
  await expect(page.locator('#product-barcode')).toBeFocused();
});

test('billing quote waits for complete prices and ignores unrelated edits', async ({ page }) => {
  const requests: unknown[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/v1/products/price-preview')) {
      requests.push(request.postDataJSON());
    }
  });
  await signIn(page, '/products/new');
  const price = page.locator('#product-unit_selling_price');
  const offer = page.locator('#product-offer_rate');
  const preview = page.locator('#product-billing-preview');
  await price.fill('350.00');
  await expect(preview).toHaveText('LKR 350.00');
  expect(requests).toEqual([{ unit_selling_price: '350.00', offer_rate: '0' }]);

  await page.locator('#product-product_name_english').fill('Quote fixture');
  await page.waitForTimeout(350);
  await expect(preview).toHaveText('LKR 350.00');
  expect(requests).toHaveLength(1);

  await price.fill('350.');
  await page.waitForTimeout(350);
  await expect(preview).toHaveText('—');
  expect(requests).toHaveLength(1);
  await price.fill('350.00');
  await expect(preview).toHaveText('LKR 350.00');

  for (const incomplete of ['', '100.0001']) {
    await offer.fill(incomplete);
    await page.waitForTimeout(350);
    await expect(preview).toHaveText('—');
    expect(requests).toHaveLength(2);
  }
  await offer.fill('10');
  await expect(preview).toHaveText('LKR 315.00');
  expect(requests.at(-1)).toEqual({ unit_selling_price: '350.00', offer_rate: '10' });
});

test('catalogue editor keeps its draft through locale, theme and viewport changes', async ({ page }, testInfo) => {
  test.setTimeout(75_000);
  await signIn(page, '/products/new');
  await page.locator('#product-product_name_english').fill('Locale draft');
  await page.locator('#product-sku').fill('000 draft');
  const language = page.locator('.top-bar select').first();
  const themes = page.locator('.top-bar select').last();
  for (const theme of ['graphite', 'pearl']) {
    await themes.selectOption(theme);
    for (const [width, height] of [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  for (const lang of ['si', 'ta', 'en'] as const) {
    await language.selectOption(lang);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages[lang].newProduct);
    await expect(page.locator('#product-product_name_english')).toHaveValue('Locale draft');
    await expect(page.locator('#product-sku')).toHaveValue('000 draft');
  }
  await language.selectOption('ta');
  await page.evaluate(() => document.documentElement.style.fontSize = '200%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.screenshot({ path: testInfo.outputPath('editor-pearl-tamil-320.png'), fullPage: true });
});
