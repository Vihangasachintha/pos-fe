import { expect, test } from '@playwright/test';
import administration from '../../src/app/administration-messages.json';
import catalogue from '../../src/app/catalogue-messages.json';
import messages from '../../src/app/messages.json';

test('catalogue skeletons follow pending reads and give way to empty, error and result states', async ({ page }) => {
  const session = Promise.withResolvers<void>();
  const configuration = Promise.withResolvers<void>();
  const initialResults = Promise.withResolvers<void>();
  const searchResults = Promise.withResolvers<void>();
  const productDetails = Promise.withResolvers<void>();
  const revision = 'a'.repeat(64);
  const product = { id: '75a573ef-b516-45e2-a2b0-c4a3cdffad0c', revision, sku: '000101' };

  await page.route('**/api/v1/me', async route => {
    await session.promise;
    await route.fulfill({ json: {
      admin_id: '32052e5f-20e2-4c42-ba8f-ac9bb8d7d55b', full_name: 'Test Admin', username: 'test',
      email_address: null, phone_number: null, preferred_language: 'en', account_status: 'active',
      last_login_at: null, session_expires_at: new Date(Date.now() + 60_000).toISOString(),
    } });
  });
  await page.route('**/api/v1/settings/fields', async route => {
    await configuration.promise;
    await route.fulfill({ json: {
      revision, placement_version: 'test', placements: [],
      fields: [{ key: 'sku', group: 'Catalogue', enabled: true, name_english: 'SKU', name_sinhala: 'SKU', name_tamil: 'SKU' }],
    } });
  });
  await page.route('**/api/v1/settings/languages', route => route.fulfill({ json: {
    revision, default_language: 'en', english_enabled: true, sinhala_enabled: true, tamil_enabled: true,
  } }));
  let failedSearch = false;
  await page.route(/\/api\/v1\/products(?:\?.*)?$/, async route => {
    if (!new URL(route.request().url()).searchParams.has('q')) {
      await initialResults.promise;
      await route.fulfill({ json: { items: [], total: 0, next_cursor: null } });
    } else if (!failedSearch) {
      failedSearch = true;
      await searchResults.promise;
      await route.fulfill({ status: 503, json: { code: 'unavailable', request_id: product.id } });
    } else {
      await route.fulfill({ json: { items: [product], total: 1, next_cursor: null } });
    }
  });
  await page.route('**/api/v1/products/' + product.id, async route => {
    await productDetails.promise;
    await route.fulfill({ json: product });
  });

  const skeleton = page.locator('superpos-loading-skeleton');
  await page.goto('/products');
  await expect(skeleton.getByRole('status')).toHaveText(messages.en.checking);
  await expect(skeleton.locator('.skeleton-form')).toBeVisible();
  session.resolve();
  await expect(skeleton.getByRole('status')).toHaveText(messages.en.loadingContent);
  const search = page.getByRole('searchbox', { name: catalogue.en.productSearch });
  await expect(search).toHaveCount(0);
  configuration.resolve();
  await expect(search).toBeEnabled();
  const results = page.locator('.supplier-results');
  const decoration = results.locator('.skeleton-table');
  await expect(decoration).toBeVisible();
  await expect(decoration).toHaveAttribute('aria-hidden', 'true');
  await expect(results.getByRole('table')).toHaveCount(0);

  await page.getByLabel(messages.en.displayLanguage).selectOption('si');
  await expect(results.getByRole('status')).toHaveText(messages.si.loadingContent);
  await page.getByLabel(messages.si.displayLanguage).selectOption('ta');
  await expect(results.getByRole('status')).toHaveText(messages.ta.loadingContent);
  await page.getByLabel(messages.ta.displayLanguage).selectOption('en');

  const shape = decoration.locator('span').first();
  const theme = page.getByLabel(messages.en.theme);
  const viewports = [[1440, 800], [1366, 768], [1024, 768], [768, 1024], [390, 844], [320, 640]] as const;
  for (const appearance of ['graphite', 'pearl']) {
    await theme.selectOption(appearance);
    await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await expect(decoration).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(shape).toHaveCSS('animation-name', 'none');

  initialResults.resolve();
  await expect(results.getByText(catalogue.en.emptyProducts)).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await search.fill(product.sku);
  await expect(decoration).toBeVisible();
  await expect(search).toBeFocused();
  searchResults.resolve();
  await expect(results.getByRole('alert')).toContainText(messages.en.unavailable);
  await expect(skeleton).toHaveCount(0);
  await results.getByRole('button', { name: administration.en.retry }).click();
  await expect(results.getByRole('cell', { name: product.sku })).toBeVisible();

  await results.getByRole('button', { name: catalogue.en.viewProduct }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.skeleton-details')).toBeVisible();
  await expect(dialog.getByRole('button', { name: administration.en.close })).toBeEnabled();
  productDetails.resolve();
  await expect(dialog.getByText(product.sku, { exact: true })).toBeVisible();
  await expect(skeleton).toHaveCount(0);
});
